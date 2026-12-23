// Edge Function `send-push` (T8.7, ADR 0076): envía los avisos en cola por Expo Push y procesa sus recibos. La llama el job de
// `pg_cron` (migración 032) con `pg_net`, no una persona: `verify_jwt` está DESACTIVADO (`supabase/config.jsonc`) y en su lugar exige
// el secreto compartido `SEND_PUSH_SECRET` en la cabecera `x-send-push-secret`. Sin ese secreto configurado responde 500 y no hace nada.
//
// Solo conecta `handler.ts` con supabase-js (clave secreta: las cuatro funciones de la cola son solo de `service_role`) y con `fetch`.
// Variables: `SEND_PUSH_SECRET` (obligatoria), `EXPO_ACCESS_TOKEN` (solo con la seguridad reforzada de Expo) y `EXPO_PUSH_BASE_URL`
// (solo para probar contra un servidor falso en local; sin ella, el de Expo).
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';

import { fetchReceipts, sendMessages, type ExpoConfig } from './expo.ts';
import { createSendPushHandler, type SendPushDeps } from './handler.ts';

const CLIENT_OPTIONS = {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
} as const;

function env(name: string): string | undefined {
  const value = Deno.env.get(name);
  return value === undefined || value === '' ? undefined : value;
}

/** `SUPABASE_SECRET_KEYS` es un JSON con las claves por nombre (`default`); el CLI local da una sola, en `SUPABASE_SECRET_KEY`. */
function secretKey(): string | undefined {
  const raw = env('SUPABASE_SECRET_KEYS');
  if (raw !== undefined) {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (typeof parsed === 'object' && parsed !== null) {
        const value = (parsed as Record<string, unknown>)['default'];
        if (typeof value === 'string' && value !== '') {
          return value;
        }
      }
    } catch {
      // No era JSON: se prueba con la clave única.
    }
  }
  return env('SUPABASE_SECRET_KEY') ?? env('SUPABASE_SERVICE_ROLE_KEY');
}

let admin: SupabaseClient | null = null;

async function rpc(name: string, args: Record<string, unknown>): Promise<unknown> {
  const url = env('SUPABASE_URL');
  const key = secretKey();
  if (url === undefined || key === undefined) {
    throw new Error('missing configuration');
  }
  admin ??= createClient(url, key, CLIENT_OPTIONS);
  const { data, error } = await admin.rpc(name, args);
  if (error !== null) {
    // Sin el mensaje: trae filas (y en ellas, tokens).
    throw new Error(`rpc failed: ${name}`);
  }
  return data;
}

const claimedSchema = z.array(
  z.object({
    notification_id: z.uuid(),
    kind: z.string(),
    token_id: z.uuid(),
    expo_token: z.string(),
  }),
);

const ticketsSchema = z.array(z.object({ ticket_id: z.uuid() }));

function expoConfig(): ExpoConfig {
  return {
    baseUrl: env('EXPO_PUSH_BASE_URL') ?? 'https://exp.host',
    accessToken: env('EXPO_ACCESS_TOKEN'),
  };
}

const deps: SendPushDeps = {
  secret: env('SEND_PUSH_SECRET'),

  async claimMessages(limit) {
    const rows = claimedSchema.parse(await rpc('claim_push_messages', { p_limit: limit }));
    return rows.map((row) => ({
      notificationId: row.notification_id,
      kind: row.kind,
      tokenId: row.token_id,
      expoToken: row.expo_token,
    }));
  },

  async recordResults(results) {
    await rpc('record_push_results', { p_results: results });
  },

  async claimReceipts(limit) {
    const rows = ticketsSchema.parse(await rpc('claim_push_receipts', { p_limit: limit }));
    return rows.map((row) => row.ticket_id);
  },

  async recordReceipts(receipts) {
    await rpc('record_push_receipts', { p_receipts: receipts });
  },

  send: (messages) => sendMessages(fetch, expoConfig(), messages),

  receipts: (ticketIds) => fetchReceipts(fetch, expoConfig(), ticketIds),

  log(event, fields) {
    console.error(JSON.stringify({ event, ...fields }));
  },
};

Deno.serve(createSendPushHandler(deps));
