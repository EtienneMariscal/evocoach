// Lógica de la Edge Function `photo-access` (T7.3, ADR 0060), SIN nada de Deno ni de Supabase: recibe sus dependencias, así que
// la prueba Jest (`__tests__/handler.test.ts`) la ejercita entera y el CI la ejecuta. `index.ts` solo las conecta.
import {
  PHOTO_ACCESS_URL_TTL_SECONDS,
  photoAccessErrorSchema,
  photoAccessRequestSchema,
  photoAccessResponseSchema,
  type PhotoAccessErrorCode,
} from '../../../shared/contracts/photo-access.ts';

/** Lo que decide la base de datos (`request_photo_access`): la ruta de la foto, o por qué no. */
export type AuthorizeResult =
  | { ok: true; path: string }
  | {
      ok: false;
      code: Extract<PhotoAccessErrorCode, 'auth' | 'forbidden' | 'rate_limited' | 'server'>;
    };

/** Lo que dice Storage al firmar. */
export type SignResult =
  | { ok: true; url: string }
  | { ok: false; code: Extract<PhotoAccessErrorCode, 'not_found' | 'server'> };

export interface PhotoAccessDeps {
  /** Llama a `request_photo_access` con la sesión de quien pide (la RLS y el registro de accesos son suyos). */
  authorize(accessToken: string, photoId: string): Promise<AuthorizeResult>;
  /** Firma la ruta en el bucket privado, con la clave secreta. Solo se llama con una ruta que devolvió `authorize`. */
  sign(path: string, expiresInSeconds: number): Promise<SignResult>;
  /** Solo el código: nunca la URL, la sesión, el id de la foto ni nada que haya escrito la persona. */
  log(event: string, fields: { code: PhotoAccessErrorCode }): void;
}

const STATUS: Record<PhotoAccessErrorCode, number> = {
  validation: 400,
  auth: 401,
  forbidden: 403,
  not_found: 404,
  rate_limited: 429,
  server: 500,
};

// Mensajes fijos (la app enseña el texto del código, no estos).
const MESSAGE: Record<PhotoAccessErrorCode, string> = {
  validation: 'Petición no válida',
  auth: 'Sesión no válida',
  forbidden: 'Sin acceso a la foto',
  not_found: 'Foto no disponible',
  rate_limited: 'Demasiadas peticiones',
  server: 'Error interno',
};

// La ruta que guarda `progress_photos` (CHECK de la migración 008): `{cliente}/{foto}.jpg`, dos UUID. Se comprueba antes de firmar
// aunque venga de la base de datos: lo único que esta función firma es una foto de progreso, nunca una ruta con `..`, otro bucket
// ni otra extensión.
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const PHOTO_PATH = new RegExp(`^${UUID}/${UUID}\\.jpg$`);

const HEADERS = {
  'Content-Type': 'application/json',
  // La URL firmada es una credencial: que ningún intermediario la guarde.
  'Cache-Control': 'no-store',
} as const;

function reply(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), { status, headers: HEADERS });
}

function fail(code: PhotoAccessErrorCode, status: number = STATUS[code]): Response {
  return reply(photoAccessErrorSchema.parse({ error: { code, message: MESSAGE[code] } }), status);
}

/** El token de `Authorization: Bearer <token>`, o `null` si falta o no tiene esa forma. */
export function bearerToken(header: string | null): string | null {
  if (header === null) {
    return null;
  }
  const match = /^Bearer (\S+)$/i.exec(header.trim());
  return match?.[1] ?? null;
}

export function createPhotoAccessHandler(
  deps: PhotoAccessDeps,
): (req: Request) => Promise<Response> {
  return async (req) => {
    try {
      if (req.method !== 'POST') {
        return fail('validation', 405);
      }
      const accessToken = bearerToken(req.headers.get('Authorization'));
      if (accessToken === null) {
        return fail('auth');
      }
      const parsed = photoAccessRequestSchema.safeParse(await req.json().catch(() => null));
      if (!parsed.success) {
        return fail('validation');
      }

      const access = await deps.authorize(accessToken, parsed.data.photoId);
      if (!access.ok) {
        deps.log('photo_access.denied', { code: access.code });
        return fail(access.code);
      }
      if (!PHOTO_PATH.test(access.path)) {
        deps.log('photo_access.bad_path', { code: 'server' });
        return fail('server');
      }

      const signed = await deps.sign(access.path, PHOTO_ACCESS_URL_TTL_SECONDS);
      if (!signed.ok) {
        deps.log('photo_access.sign_failed', { code: signed.code });
        return fail(signed.code);
      }
      const body = photoAccessResponseSchema.safeParse({
        url: signed.url,
        expiresInSeconds: PHOTO_ACCESS_URL_TTL_SECONDS,
      });
      if (!body.success) {
        deps.log('photo_access.bad_url', { code: 'server' });
        return fail('server');
      }
      return reply(body.data, 200);
    } catch {
      // Una dependencia lanzó (red caída, Storage inalcanzable…): se cuenta, sin el error (puede llevar la URL o la ruta).
      deps.log('photo_access.unexpected', { code: 'server' });
      return fail('server');
    }
  };
}
