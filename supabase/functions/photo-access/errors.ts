// Traducción de los fallos de Storage a los códigos de `photo-access`. Sin Deno ni Supabase (la prueba Jest los recorre): recibe el error
// tal como llega y solo mira los campos que necesita.
import type { SignResult } from './handler.ts';

function field(value: unknown, name: string): unknown {
  return typeof value === 'object' && value !== null
    ? (value as Record<string, unknown>)[name]
    : undefined;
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
