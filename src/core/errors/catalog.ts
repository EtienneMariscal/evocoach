/**
 * El catálogo ÚNICO de errores de la app (plan §3.6, ADR 0018). Cada código lleva su tipo (`kind`) y si es pasajero
 * (`retryable`: repetir lo mismo puede salir bien). Es TypeScript puro: lo importan el `domain/` de las features, los
 * repositorios, los hooks y la UI.
 *
 * Reglas del catálogo:
 *   - Cada código tiene su texto en `locales/es/errors.json` (`errors:<código>`); una prueba exige que coincidan las dos listas.
 *     Un código nuevo se añade AQUÍ y en ese fichero, y nada más.
 *   - Lo que la pantalla enseña es siempre el texto del código, jamás el mensaje del servidor (puede repetir lo que escribió la
 *     persona: el correo, el nombre…).
 *
 * Tipos (`kind`):
 *   network       sin conexión o conexión rota
 *   auth          la sesión falta o caducó: hay que volver a iniciar sesión (NO es «credenciales malas», que es `validation`)
 *   forbidden     no tiene permiso (RLS, rol, consentimiento)
 *   not_found     no existe, o no se ve
 *   conflict      el estado ya cambió (duplicado, ya hecho, archivado)
 *   validation    un dato no vale
 *   rate_limited  demasiados intentos
 *   server        fallo del servidor, de la base de datos o de una configuración nuestra
 *   unknown       lo que no se reconoce
 */
export const ERROR_KINDS = [
  'network',
  'auth',
  'forbidden',
  'not_found',
  'conflict',
  'validation',
  'rate_limited',
  'server',
  'unknown',
] as const;

export type ErrorKind = (typeof ERROR_KINDS)[number];

type CatalogEntry = { readonly kind: ErrorKind; readonly retryable: boolean };

const fixed = (kind: ErrorKind): CatalogEntry => ({ kind, retryable: false });
const transient = (kind: ErrorKind): CatalogEntry => ({ kind, retryable: true });

export const ERROR_CATALOG = {
  // Genéricos: uno por tipo.
  unknown: fixed('unknown'),
  network: transient('network'),
  auth: fixed('auth'),
  forbidden: fixed('forbidden'),
  not_found: fixed('not_found'),
  conflict: fixed('conflict'),
  validation: fixed('validation'),
  rate_limited: fixed('rate_limited'),
  server: transient('server'),
  // No se pudo guardar en el dispositivo (la cola de escrituras sin conexión, ADR 0002): repetir puede salir bien (p. ej. si aún estaba abriéndose).
  local_storage: transient('unknown'),
  // La base local de la cola no se pudo leer (clave perdida) y hubo que empezar otra: lo que no se había enviado se perdió (T6.10). Repetir no lo recupera.
  local_data_reset: fixed('unknown'),
  // Fotos (T7.1, ADR 0058): la cámara o la galería no se abrieron; la foto no se pudo reducir; no cabe en el tope aun a la calidad más baja.
  photo_unavailable: transient('unknown'),
  photo_processing_failed: transient('unknown'),
  photo_too_large: fixed('validation'),
  // Avisos push (T8.5, ADR 0074): el sistema no dio el token de este dispositivo (sin red, sin Google Play, sin Firebase en esta build): repetir puede salir bien.
  push_unavailable: transient('unknown'),
  // Alta e invitaciones (migración 007).
  already_onboarded: fixed('conflict'),
  invalid_onboarding: fixed('validation'),
  invitation_invalid: fixed('not_found'),
  invitation_expired: fixed('conflict'),
  already_linked: fixed('conflict'),
  not_linked: fixed('forbidden'),
  underage: fixed('validation'),
  // Invitaciones del profesional (`create_invitation` y `revoke_invitation`, migración 007).
  too_many_invitations: fixed('conflict'),
  invalid_invitation_state: fixed('conflict'),
  // Planes y check-ins.
  plan_empty: fixed('validation'),
  plan_archived: fixed('conflict'),
  // Publicar o archivar un plan que no está en el estado que hace falta (`publish_plan` y `archive_plan`, migración 021).
  invalid_plan_state: fixed('conflict'),
  already_submitted: fixed('conflict'),
  // Un tope por cuenta (migración 047, ADR 0097): ya hay demasiadas filas de eso. Repetirlo no cambia nada.
  limit_reached: fixed('conflict'),
  consent_missing: fixed('forbidden'),
  // Cancelar el borrado de la cuenta cuando ya ha empezado (`cancel_account_deletion`, migración 037).
  deletion_started: fixed('conflict'),
  // Acceso (Supabase Auth).
  invalid_credentials: fixed('validation'),
  email_not_confirmed: fixed('validation'),
  email_exists: fixed('conflict'),
  weak_password: fixed('validation'),
  same_password: fixed('validation'),
  invalid_code: fixed('validation'),
} as const satisfies Record<string, CatalogEntry>;

export type AppErrorCode = keyof typeof ERROR_CATALOG;

/** La clave de i18n del texto de un código: `errors:<código>`. */
export type ErrorMessageKey = `errors:${AppErrorCode}`;

// Un `Set` y no una consulta al objeto: un valor como «constructor» no puede coincidir con algo heredado de `Object`.
const CODES: ReadonlySet<string> = new Set(Object.keys(ERROR_CATALOG));

export function isAppErrorCode(value: unknown): value is AppErrorCode {
  return typeof value === 'string' && CODES.has(value);
}

export function errorKindOf(code: AppErrorCode): ErrorKind {
  return ERROR_CATALOG[code].kind;
}

export function isRetryableCode(code: AppErrorCode): boolean {
  return ERROR_CATALOG[code].retryable;
}

export function errorMessageKey(code: AppErrorCode): ErrorMessageKey {
  return `errors:${code}`;
}
