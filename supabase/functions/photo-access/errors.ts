// Traducción de los fallos de la base de datos y de Storage a los códigos de `photo-access`. Sin Deno ni Supabase (la prueba Jest
// los recorre): reciben el error tal como llega y solo miran los campos que necesitan.
import type { AuthorizeResult, SignResult } from './handler.ts';

function field(value: unknown, name: string): unknown {
  return typeof value === 'object' && value !== null
    ? (value as Record<string, unknown>)[name]
    : undefined;
}

/**
 * El error de `request_photo_access`. El mensaje ES el código estable de la migración 023 (`forbidden` con 42501, `rate_limited`
 * con P0001). Un 42501 con otro mensaje («permission denied for function…») es una llamada sin usuario (la clave anónima como
 * sesión); un 401 o un `PGRST301`/`PGRST303` es una sesión mal firmada o caducada. Lo demás es del servidor.
 */
export function mapAuthorizeFailure(
  failure: unknown,
  httpStatus: number | null,
): Extract<AuthorizeResult, { ok: false }>['code'] {
  const code = field(failure, 'code');
  const message = field(failure, 'message');
  if (code === '42501' && message === 'forbidden') {
    return 'forbidden';
  }
  if (code === 'P0001' && message === 'rate_limited') {
    return 'rate_limited';
  }
  if (httpStatus === 401 || code === 'PGRST301' || code === 'PGRST303' || code === '42501') {
    return 'auth';
  }
  return 'server';
}

/**
 * El error de `createSignedUrl`. Storage dice «no existe» con el 404 en el cuerpo (a veces dentro de un HTTP 400) o con el texto
 * «Object not found»; todo lo demás es un fallo de Storage.
 */
export function mapSignFailure(failure: unknown): Extract<SignResult, { ok: false }>['code'] {
  const status = Number(field(failure, 'statusCode') ?? field(failure, 'status'));
  const message = field(failure, 'message');
  if (status === 404 || (typeof message === 'string' && /object not found/i.test(message))) {
    return 'not_found';
  }
  return 'server';
}
