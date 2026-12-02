/**
 * Los fallos del alta que la app distingue. Son códigos de error de la app (`errors:<código>` en i18n): la pantalla enseña
 * siempre el texto de ese código, nunca el mensaje del servidor (el de una restricción repite la fila entera, con el nombre).
 */
export type OnboardingErrorCode =
  | 'invitation_invalid'
  | 'invitation_expired'
  | 'already_linked'
  | 'invalid_onboarding'
  | 'already_onboarded'
  | 'consent_missing'
  | 'rate_limited'
  | 'forbidden'
  | 'auth'
  | 'network'
  | 'unknown';

/** El resultado de una acción del alta: bien (con lo que devuelva), o el código del fallo. */
export type OnboardingOutcome<T extends object = object> =
  ({ readonly ok: true } & T) | { readonly ok: false; readonly error: OnboardingErrorCode };

const INVITATION_ERRORS: ReadonlySet<OnboardingErrorCode> = new Set([
  'invitation_invalid',
  'invitation_expired',
  'already_linked',
]);

/** `true` cuando el fallo es del código de invitación: la salida es probar con otro, no reintentar. */
export function isInvitationError(code: OnboardingErrorCode): boolean {
  return INVITATION_ERRORS.has(code);
}

/** Para las consultas de TanStack Query, que esperan una excepción: lleva el código y nada más. */
export class OnboardingError extends Error {
  readonly code: OnboardingErrorCode;

  constructor(code: OnboardingErrorCode) {
    super(code);
    this.name = 'OnboardingError';
    this.code = code;
  }
}

/** Lo único que se mira de un error de PostgREST (el real lo cumple de forma estructural). */
export type RpcErrorLike = {
  readonly code?: string | undefined;
  readonly message?: string | undefined;
};

// Los códigos que las RPC de alta lanzan (el mensaje de la excepción es el código estable). Un `Map` y no un objeto: un mensaje
// como «constructor» no puede coincidir con algo heredado de `Object`.
const BY_MESSAGE = new Map<string, OnboardingErrorCode>([
  ['already_onboarded', 'already_onboarded'],
  ['rate_limited', 'rate_limited'],
  ['forbidden', 'forbidden'],
  ['invalid_onboarding', 'invalid_onboarding'],
]);

// Los códigos de error de datos de PostgreSQL: una restricción (23514) o un valor nulo (23502) que no vale en el alta.
const INVALID_DATA = new Set(['23514', '23502']);

/**
 * Traduce un error de PostgREST (lo que devuelve `supabase-js` al llamar a una RPC o leer una tabla) a un código de la app.
 * Sin red, `supabase-js` devuelve un error sin código (`''`) con el mensaje del `fetch`.
 */
export function classifyRpcError(error: RpcErrorLike): OnboardingErrorCode {
  const known = error.message === undefined ? undefined : BY_MESSAGE.get(error.message);
  if (known !== undefined) {
    return known;
  }
  if (error.code === undefined || error.code === '') {
    return 'network';
  }
  if (INVALID_DATA.has(error.code)) {
    return 'invalid_onboarding';
  }
  // Sin sesión (o con el token caducado) PostgREST responde «permission denied» (42501) o un código PGRST3xx.
  if (error.code === '42501' || error.code.startsWith('PGRST3')) {
    return 'auth';
  }
  return 'unknown';
}

const RESULT_ERRORS = new Set<OnboardingErrorCode>([
  'invitation_invalid',
  'invitation_expired',
  'already_linked',
  'invalid_onboarding',
  'forbidden',
]);

/** El `error` de un `{"ok": false, "error": …}` que devuelve una RPC; cualquier valor que no se conozca es `unknown`. */
export function classifyResultError(error: unknown): OnboardingErrorCode {
  return typeof error === 'string' && RESULT_ERRORS.has(error as OnboardingErrorCode)
    ? (error as OnboardingErrorCode)
    : 'unknown';
}
