// Lo que comparten las Edge Functions, sin nada de Deno ni de Supabase: se prueba en Jest.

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

type Env = (name: string) => string | undefined;

/**
 * La clave de una variable que es un JSON con las claves por nombre: la `default` o, si no hay ninguna con ese nombre, la única que haya (cambiar una
 * filtrada deja solo la nueva, con otro nombre). Con varias y ninguna `default` no se adivina.
 */
function namedKey(raw: string | undefined): string | undefined {
  if (raw === undefined) {
    return undefined;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return undefined; // No era JSON: se prueba con la clave única.
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return undefined;
  }
  const keys = new Map(
    Object.entries(parsed).filter(
      (entry): entry is [string, string] => typeof entry[1] === 'string' && entry[1] !== '',
    ),
  );
  return keys.get('default') ?? (keys.size === 1 ? [...keys.values()][0] : undefined);
}

/**
 * La clave secreta de la plataforma: `SUPABASE_SECRET_KEYS` las trae por nombre; el CLI local da una sola, en `SUPABASE_SECRET_KEY`. `env` da
 * `undefined` para una variable que no está o está vacía.
 */
export function platformSecretKey(env: Env): string | undefined {
  return (
    namedKey(env('SUPABASE_SECRET_KEYS')) ??
    env('SUPABASE_SECRET_KEY') ??
    env('SUPABASE_SERVICE_ROLE_KEY')
  );
}

/** La clave pública de la plataforma, igual: con ella y la sesión de una persona se llama a la base como esa persona. */
export function platformPublishableKey(env: Env): string | undefined {
  return (
    namedKey(env('SUPABASE_PUBLISHABLE_KEYS')) ??
    env('SUPABASE_PUBLISHABLE_KEY') ??
    env('SUPABASE_ANON_KEY')
  );
}
