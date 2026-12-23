// Edge Function `delete-account` (T9.4, ADR 0084): borra de verdad las cuentas cuyos 14 días de gracia han pasado. La llama el job de
// `pg_cron` (migración 037) con `pg_net`, no una persona: `verify_jwt` está DESACTIVADO (`supabase/config.jsonc`) y en su lugar exige el
// secreto compartido `DELETE_ACCOUNT_SECRET` en la cabecera `x-delete-account-secret`. Sin ese secreto configurado responde 500 y no hace nada.
//
// No admite ningún parámetro: a quién borrar lo dice solo la base (`claim_due_deletions`), nunca quien llama.
//
// Solo conecta `handler.ts` con supabase-js (clave secreta: las dos funciones de la base y borrar un usuario son solo de `service_role`).
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';

import { platformSecretKey } from '../_shared/platform.ts';
import { createDeleteAccountHandler, type DeleteAccountDeps } from './handler.ts';

const CLIENT_OPTIONS = {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
} as const;

function env(name: string): string | undefined {
  const value = Deno.env.get(name);
  return value === undefined || value === '' ? undefined : value;
}

let client: SupabaseClient | null = null;

function admin(): SupabaseClient {
  const url = env('SUPABASE_URL');
  const key = platformSecretKey(env);
  if (url === undefined || key === undefined) {
    throw new Error('missing configuration');
  }
  client ??= createClient(url, key, CLIENT_OPTIONS);
  return client;
}

const claimedSchema = z.array(z.object({ user_id: z.uuid() }));
const objectsSchema = z.array(z.object({ bucket_id: z.string(), name: z.string() }));

// Los errores van sin su mensaje: el de la base o el de Storage pueden llevar el id de la persona.
const deps: DeleteAccountDeps = {
  secret: env('DELETE_ACCOUNT_SECRET'),

  async claimAccounts(limit) {
    const { data, error } = await admin().rpc('claim_due_deletions', { p_limit: limit });
    if (error !== null) {
      throw new Error('claim failed');
    }
    return claimedSchema.parse(data).map((row) => row.user_id);
  },

  async listObjects(userId, limit) {
    const { data, error } = await admin().rpc('account_storage_objects', {
      p_user_id: userId,
      p_limit: limit,
    });
    if (error !== null) {
      throw new Error('list failed');
    }
    return objectsSchema.parse(data).map((row) => ({ bucket: row.bucket_id, name: row.name }));
  },

  async removeObjects(bucket, names) {
    const { data, error } = await admin().storage.from(bucket).remove(names);
    if (error !== null) {
      throw new Error('remove failed');
    }
    return data.length;
  },

  async deleteUser(userId) {
    const { error } = await admin().auth.admin.deleteUser(userId);
    if (error !== null) {
      throw new Error('delete failed');
    }
  },

  log(event, fields) {
    console.error(JSON.stringify({ event, ...fields }));
  },
};

Deno.serve(createDeleteAccountHandler(deps));
