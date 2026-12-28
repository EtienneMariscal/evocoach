// Edge Function `photo-access` (T7.3, ADR 0060): una URL firmada de 60 s para ver una foto de progreso.
//
//   1. `request_photo_access` (SQL, con la sesión de quien pide) decide si puede verla (dueño, o profesional con vínculo activo y
//      consentimiento de fotos), limita el ritmo, REGISTRA el acceso y devuelve la ruta que guarda la fila.
//   2. Esta función firma esa ruta con la clave secreta y devuelve la URL. La ruta no la manda nadie.
//
// Solo conecta `handler.ts` con supabase-js y la plataforma; la lógica y sus pruebas están allí. `verify_jwt` está activo
// (`supabase/config.jsonc`): la plataforma rechaza antes de llegar aquí lo que no lleve una sesión de usuario.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

import { platformPublishableKey, platformSecretKey } from '../_shared/platform.ts';
import { mapAuthorizeFailure } from '../_shared/session.ts';
import { mapSignFailure } from './errors.ts';
import { createPhotoAccessHandler, type PhotoAccessDeps } from './handler.ts';

const BUCKET = 'progress-photos';

const CLIENT_OPTIONS = {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
} as const;

function env(name: string): string | undefined {
  const value = Deno.env.get(name);
  return value === undefined || value === '' ? undefined : value;
}

interface Config {
  url: string;
  publishableKey: string;
  secretKey: string;
}

function readConfig(): Config | null {
  const url = env('SUPABASE_URL');
  const publishableKey = platformPublishableKey(env);
  const secretKey = platformSecretKey(env);
  return url === undefined || publishableKey === undefined || secretKey === undefined
    ? null
    : { url, publishableKey, secretKey };
}

let admin: SupabaseClient | null = null;

const deps: PhotoAccessDeps = {
  async authorize(accessToken, photoId) {
    const config = readConfig();
    if (config === null) {
      return { ok: false, code: 'server' };
    }
    // La sesión de quien pide: `auth.uid()` en la base de datos es esa persona, y es a ella a quien se le aplican la RLS, el
    // límite y el registro.
    const user = createClient(config.url, config.publishableKey, {
      ...CLIENT_OPTIONS,
      global: { headers: { Authorization: `Bearer ${accessToken}` } },
    });
    const { data, error, status } = await user.rpc('request_photo_access', { p_photo_id: photoId });
    if (error !== null) {
      return { ok: false, code: mapAuthorizeFailure(error, status) };
    }
    return typeof data === 'string' ? { ok: true, path: data } : { ok: false, code: 'server' };
  },

  async sign(path, expiresInSeconds) {
    const config = readConfig();
    if (config === null) {
      return { ok: false, code: 'server' };
    }
    admin ??= createClient(config.url, config.secretKey, CLIENT_OPTIONS);
    const { data, error } = await admin.storage
      .from(BUCKET)
      .createSignedUrl(path, expiresInSeconds);
    if (error !== null) {
      return { ok: false, code: mapSignFailure(error) };
    }
    return { ok: true, url: data.signedUrl };
  },

  log(event, fields) {
    console.error(JSON.stringify({ event, code: fields.code }));
  },
};

Deno.serve(createPhotoAccessHandler(deps));
