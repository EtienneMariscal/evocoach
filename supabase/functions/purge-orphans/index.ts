// Edge Function `purge-orphans` (T9.5, ADR 0085): borra de Storage los archivos que se han quedado sin su fila. La llama el job de `pg_cron`
// (migración 038) con `pg_net`, no una persona: `verify_jwt` está DESACTIVADO (`supabase/config.jsonc`) y en su lugar exige el secreto
// compartido `PURGE_ORPHANS_SECRET` en la cabecera `x-purge-orphans-secret`. Sin ese secreto configurado responde 500 y no hace nada.
//
// No admite ningún parámetro: qué borrar lo dice solo la base (`orphan_storage_objects`), nunca quien llama.
//
// Solo conecta `handler.ts` con supabase-js (clave secreta: la función de la base y borrar archivos ajenos son solo de `service_role`).
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';

import { platformSecretKey } from '../_shared/platform.ts';
import { createPurgeOrphansHandler, type PurgeOrphansDeps } from './handler.ts';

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

const objectsSchema = z.array(z.object({ bucket_id: z.string(), name: z.string() }));

// Los errores van sin su mensaje: el de la base o el de Storage pueden llevar el nombre de un archivo.
const deps: PurgeOrphansDeps = {
  secret: env('PURGE_ORPHANS_SECRET'),

  async listOrphans(limit) {
    const { data, error } = await admin().rpc('orphan_storage_objects', { p_limit: limit });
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

  log(event, fields) {
    console.error(JSON.stringify({ event, ...fields }));
  },
};

Deno.serve(createPurgeOrphansHandler(deps));
