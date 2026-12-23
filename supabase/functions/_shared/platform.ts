// Lo que comparten las Edge Functions que llama un job y no una persona, sin nada de Deno ni de Supabase: se prueba en Jest.

/** Comparación en tiempo constante (para textos del mismo largo): no delata el secreto carácter a carácter. */
export function sameSecret(given: string, expected: string): boolean {
  const a = new TextEncoder().encode(given);
  const b = new TextEncoder().encode(expected);
  let difference = a.length ^ b.length;
  for (let index = 0; index < b.length; index += 1) {
    difference |= (a[index] ?? 0) ^ (b[index] ?? 0);
  }
  return difference === 0;
}

/**
 * La clave secreta de la plataforma: `SUPABASE_SECRET_KEYS` es un JSON con las claves por nombre (`default`); el CLI local da una sola, en
 * `SUPABASE_SECRET_KEY`. `env` da `undefined` para una variable que no está o está vacía.
 */
export function platformSecretKey(env: (name: string) => string | undefined): string | undefined {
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
