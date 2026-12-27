// Edge Function `export-my-data` (T9.6, ADR 0091): una copia de los datos de quien llama, en archivos .zip del bucket privado `exports`.
//
// Hace un archivo por llamada: la app llama hasta que está lista. Los datos y qué fotos tocan los saca de la base con la sesión de la persona, así que
// solo puede leer lo suyo. La clave secreta solo baja esas fotos, sube los .zip, los anota y firma las descargas. `verify_jwt` está activo
// (`supabase/config.jsonc`).
//
// Solo conecta `handler.ts` con supabase-js; la lógica y sus pruebas están allí.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';

import { platformPublishableKey, platformSecretKey } from '../_shared/platform.ts';
import { mapAuthorizeFailure } from '../_shared/session.ts';
import { accountDataSchema } from './files.ts';
import { ExportFailure, createExportMyDataHandler, type ExportMyDataDeps } from './handler.ts';

const CLIENT_OPTIONS = {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
} as const;

function env(name: string): string | undefined {
  const value = Deno.env.get(name);
  return value === undefined || value === '' ? undefined : value;
}

function connect(key: string | undefined, accessToken?: string): SupabaseClient {
  const url = env('SUPABASE_URL');
  if (url === undefined || key === undefined) {
    throw new Error('missing configuration');
  }
  return createClient(url, key, {
    ...CLIENT_OPTIONS,
    ...(accessToken === undefined
      ? {}
      : { global: { headers: { Authorization: `Bearer ${accessToken}` } } }),
  });
}

const asPerson = (accessToken: string) => connect(platformPublishableKey(env), accessToken);
let adminClient: SupabaseClient | null = null;
const admin = () => (adminClient ??= connect(platformSecretKey(env)));

/** Lo que devolvió una llamada con la sesión de la persona. Los errores van sin su mensaje: puede llevar datos. */
function read<T>(
  schema: z.ZodType<T>,
  { data, error, status }: { data: unknown; error: unknown; status: number },
): T {
  if (error !== null) {
    throw new ExportFailure(mapAuthorizeFailure(error, status));
  }
  return schema.parse(data);
}

const exportSchema = z.object({
  id: z.uuid(),
  user_id: z.uuid(),
  files: z.number(),
  expires_at: z.string().nullable(),
});
const readySchema = z.object({
  id: z.uuid(),
  user_id: z.uuid(),
  files: z.number(),
  ready_at: z.string(),
});
const photosSchema = z.array(
  z.object({
    photo_id: z.uuid(),
    storage_path: z.string(),
    local_date: z.string(),
    pose: z.string(),
    stored: z.boolean(),
  }),
);
const stepSchema = z.object({ files: z.number(), expires_at: z.string().nullable() });

const deps: ExportMyDataDeps = {
  async requestExport(accessToken) {
    const row = read(exportSchema, await asPerson(accessToken).rpc('request_data_export').single());
    return { id: row.id, userId: row.user_id, files: row.files, expiresAt: row.expires_at };
  },

  async readyExport(accessToken) {
    const row = read(
      readySchema.nullable(),
      await asPerson(accessToken)
        .from('data_exports')
        .select('id,user_id,files,ready_at')
        .gt('expires_at', new Date().toISOString())
        .order('ready_at', { ascending: false })
        .limit(1)
        .maybeSingle(),
    );
    return row && { id: row.id, userId: row.user_id, files: row.files, readyAt: row.ready_at };
  },

  async readData(accessToken) {
    return read(accountDataSchema, await asPerson(accessToken).rpc('export_my_data'));
  },

  async listPhotos(accessToken, exportId) {
    const rows = read(
      photosSchema,
      await asPerson(accessToken).rpc('data_export_photos', { p_export_id: exportId }),
    );
    return rows.map((row) => ({
      id: row.photo_id,
      path: row.storage_path,
      localDate: row.local_date,
      pose: row.pose,
      stored: row.stored,
    }));
  },

  async downloadPhoto(path) {
    const { data, error } = await admin().storage.from('progress-photos').download(path);
    if (error !== null) {
      throw new Error('download failed');
    }
    return new Uint8Array(await data.arrayBuffer());
  },

  async upload(path, data) {
    const { error } = await admin()
      .storage.from('exports')
      .upload(path, data, { contentType: 'application/zip', cacheControl: '0', upsert: true });
    if (error !== null) {
      throw new Error('upload failed');
    }
  },

  async advance(exportId, { files, lastPhotoId, uploaded }) {
    const { data, error } = await admin()
      .rpc('advance_data_export', {
        p_export_id: exportId,
        p_files: files,
        p_last_photo_id: lastPhotoId,
        p_uploaded: uploaded,
      })
      .single();
    if (error !== null) {
      throw new Error('advance failed');
    }
    const step = stepSchema.parse(data);
    return { files: step.files, expiresAt: step.expires_at };
  },

  async sign(path, expiresInSeconds, downloadName) {
    const { data, error } = await admin()
      .storage.from('exports')
      .createSignedUrl(path, expiresInSeconds, { download: downloadName });
    if (error !== null) {
      throw new Error('sign failed');
    }
    return data.signedUrl;
  },

  now: () => new Date(),

  log(event, fields) {
    console.error(JSON.stringify({ event, ...fields }));
  },
};

Deno.serve(createExportMyDataHandler(deps));
