// Hermes trae un `URL` sin `hostname`: sin el polyfill `isAllowedUrl` lanzaría en el móvil aunque la URL sea correcta.
import 'react-native-url-polyfill/auto';

import { z } from 'zod';

import { isEuSentryDsn } from './monitoring';

/**
 * Variables de entorno de la app, validadas con Zod al arrancar (plan §3.2 y §10.3). Solo existen variables
 * `EXPO_PUBLIC_*`: se incrustan en el bundle y las puede leer cualquiera que tenga la app, así que NUNCA llevan un secreto
 * (regla 1 de CLAUDE.md). Los valores de cada entorno los pone EAS (perfiles `staging` y `production`) y, en local, un
 * `.env.local` que no se commitea (ver `.env.example`).
 */

/** Hosts en los que se admite `http://` (desarrollo): el propio móvil con `adb reverse`, el emulador y la red local. */
const LOCAL_HTTP_HOST =
  /^(localhost|127\.0\.0\.1|10\.0\.2\.2|192\.168\.\d{1,3}\.\d{1,3}|10\.\d{1,3}\.\d{1,3}\.\d{1,3})$/;

function isAllowedUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      url.protocol === 'https:' || (url.protocol === 'http:' && LOCAL_HTTP_HOST.test(url.hostname))
    );
  } catch {
    return false;
  }
}

/** El payload de un JWT (las claves antiguas `anon` y `service_role` lo son), o `null` si no lo es. */
function jwtPayload(value: string): Record<string, unknown> | null {
  const parts = value.split('.');
  if (parts.length !== 3) {
    return null;
  }
  try {
    const base64 = (parts[1] ?? '').replace(/-/g, '+').replace(/_/g, '/');
    const json = atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '='));
    const payload: unknown = JSON.parse(json);
    return typeof payload === 'object' && payload !== null
      ? (payload as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

export type PublicKeyVerdict = 'ok' | 'secret' | 'unknown';

/**
 * ¿Es esta una clave que se puede poner en la app? La clave pública nueva (`sb_publishable_…`) o la antigua `anon`. Una
 * clave secreta (`sb_secret_…`, o un JWT con rol `service_role`) se rechaza con un aviso propio: pegarla aquí por error
 * sería una fuga grave (regla 1 de CLAUDE.md).
 */
export function classifySupabaseKey(value: string): PublicKeyVerdict {
  if (value.startsWith('sb_publishable_')) {
    return 'ok';
  }
  if (value.startsWith('sb_secret_')) {
    return 'secret';
  }
  const payload = jwtPayload(value);
  if (payload !== null) {
    if (payload.role === 'anon') {
      return 'ok';
    }
    if (payload.role === 'service_role') {
      return 'secret';
    }
  }
  return 'unknown';
}

export const envSchema = z.object({
  EXPO_PUBLIC_SUPABASE_URL: z
    .string()
    .refine(
      isAllowedUrl,
      'debe ser una URL https (http solo en localhost, 10.0.2.2 o la red local)',
    ),
  EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: z
    .string()
    .min(1, 'falta')
    .refine(
      (value) => classifySupabaseKey(value) !== 'secret',
      'es una clave SECRETA: nunca en la app',
    )
    .refine(
      (value) => classifySupabaseKey(value) === 'ok',
      'no es una clave pública de Supabase (sb_publishable_… o la clave anon)',
    ),
  // Opcional: sin DSN no se manda nada a Sentry (desarrollo). Vacío cuenta como ausente (un `.env` con la línea sin rellenar).
  EXPO_PUBLIC_SENTRY_DSN: z.preprocess(
    (value) => (value === '' ? undefined : value),
    z
      .string()
      .refine(
        isEuSentryDsn,
        'debe ser el DSN de un proyecto de Sentry de la región UE (https://<clave>@o<id>.ingest.de.sentry.io/<proyecto>)',
      )
      .optional(),
  ),
});

export type Env = z.infer<typeof envSchema>;

/**
 * Valida un objeto de variables. Si algo falla, lanza con el nombre de cada variable y el motivo, sin repetir nunca su valor
 * (una clave mal pegada no debe acabar en un registro).
 */
export function parseEnv(raw: Record<string, string | undefined>): Env {
  const result = envSchema.safeParse(raw);
  if (result.success) {
    return result.data;
  }
  const problems = result.error.issues.map((issue) => {
    const name = String(issue.path[0] ?? 'env');
    const missing = raw[name] === undefined || raw[name] === '';
    return `  - ${name}: ${missing ? 'falta' : issue.message}`;
  });
  throw new Error(
    `Configuración de entorno no válida:\n${problems.join('\n')}\nRevisa .env.local (ver .env.example) o las variables del perfil de EAS.`,
  );
}

let cached: Env | undefined;

/**
 * El entorno de esta app, leído una vez. Cada `process.env.EXPO_PUBLIC_*` se escribe con su nombre completo porque Expo solo
 * incrusta las referencias literales (no `process.env[nombre]`).
 */
export function getEnv(): Env {
  cached ??= parseEnv({
    EXPO_PUBLIC_SUPABASE_URL: process.env.EXPO_PUBLIC_SUPABASE_URL,
    EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    EXPO_PUBLIC_SENTRY_DSN: process.env.EXPO_PUBLIC_SENTRY_DSN,
  });
  return cached;
}

/** Solo para pruebas: olvida el entorno leído. */
export function resetEnvCache(): void {
  cached = undefined;
}
