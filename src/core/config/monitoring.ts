import Constants from 'expo-constants';

/**
 * Configuración del registro de fallos (T2.10, ADR 0021). Va aparte de `getEnv()`: si el entorno de Supabase está mal
 * configurado, `getEnv()` lanza, y justo entonces interesa que Sentry siga arrancando para enterarnos.
 */

/**
 * ¿Es este el DSN de un proyecto de Sentry en la región UE (Fráncfort)? El host de ingesta de la UE acaba en `.de.sentry.io`
 * (`o<id>.ingest.de.sentry.io`); el de EE. UU. no. Se rechaza el resto a propósito: los fallos de una app de salud no salen de
 * la UE (plan §7.3). El DSN es público por diseño (solo permite ENVIAR eventos), pero un DSN antiguo con `clave:secreto@` no
 * se admite.
 */
const EU_DSN = /^https:\/\/[A-Za-z0-9]+@([A-Za-z0-9-]+\.)*de\.sentry\.io\/[0-9]+$/;

export function isEuSentryDsn(value: string): boolean {
  return EU_DSN.test(value);
}

/**
 * El DSN de Sentry de esta compilación, o `undefined` si no hay (desarrollo, o un build sin él) o no vale. No lanza: un DSN mal
 * puesto no debe impedir arrancar (el esquema de `getEnv()` sí lo señala, con el nombre de la variable). Se lee con su nombre
 * literal porque Expo solo incrusta las referencias literales a `process.env.EXPO_PUBLIC_*`.
 */
export function readSentryDsn(): string | undefined {
  const raw = process.env.EXPO_PUBLIC_SENTRY_DSN;
  return raw !== undefined && isEuSentryDsn(raw) ? raw : undefined;
}

const APP_VARIANTS = ['development', 'staging', 'production'] as const;
export type AppVariantName = (typeof APP_VARIANTS)[number];

/** La variante de esta compilación (`extra.appVariant`, que fija `app.config.ts`). Sin ella, `development`. */
export function readAppVariant(): AppVariantName {
  const raw: unknown = Constants.expoConfig?.extra?.appVariant;
  return APP_VARIANTS.find((variant) => variant === raw) ?? 'development';
}
