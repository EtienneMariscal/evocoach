// Lo que comparten las Edge Functions que llama una persona con su sesión, sin nada de Deno ni de Supabase: se prueba en Jest.

function field(value: unknown, name: string): unknown {
  return typeof value === 'object' && value !== null
    ? (value as Record<string, unknown>)[name]
    : undefined;
}

/**
 * El error de una RPC llamada con la sesión de la persona. El mensaje ES el código estable de la migración (`forbidden` con 42501, `rate_limited`
 * con P0001). Un 42501 con otro mensaje («permission denied for function…») es una llamada sin usuario (la clave anónima como
 * sesión); un 401 o un `PGRST301`/`PGRST303` es una sesión mal firmada o caducada. Lo demás es del servidor.
 */
export function mapAuthorizeFailure(
  failure: unknown,
  httpStatus: number | null,
): 'auth' | 'forbidden' | 'rate_limited' | 'server' {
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

/** El token de `Authorization: Bearer <token>`, o `null` si falta o no tiene esa forma. */
export function bearerToken(header: string | null): string | null {
  if (header === null) {
    return null;
  }
  const match = /^Bearer (\S+)$/i.exec(header.trim());
  return match?.[1] ?? null;
}
