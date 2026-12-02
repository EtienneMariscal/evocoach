/**
 * Los fallos de autenticación que la app distingue. Son códigos de error de la app (`errors:<código>` en i18n): la pantalla
 * enseña siempre el texto de ese código, nunca el mensaje del servidor (que puede repetir lo escrito, p. ej. el correo).
 */
export type AuthErrorCode =
  | 'invalid_credentials'
  | 'email_not_confirmed'
  | 'email_exists'
  | 'weak_password'
  | 'same_password'
  | 'invalid_code'
  | 'rate_limited'
  | 'network'
  | 'auth'
  | 'unknown';

/** El resultado de una acción de autenticación: bien, o el código del fallo. */
export type AuthResult =
  { readonly ok: true } | { readonly ok: false; readonly error: AuthErrorCode };

/** Lo único que se mira de un error de Supabase Auth (el real lo cumple de forma estructural). */
export type AuthErrorLike = {
  readonly name?: string | undefined;
  readonly code?: string | undefined;
  readonly status?: number | undefined;
};

// Un `Map` y no un objeto: un código como «constructor» no puede coincidir con algo heredado de `Object`.
const BY_CODE = new Map<string, AuthErrorCode>([
  ['invalid_credentials', 'invalid_credentials'],
  ['email_not_confirmed', 'email_not_confirmed'],
  // El alta con un correo ya registrado y verificado NO se ofusca: el servidor responde con este error (comprobado en local).
  ['user_already_exists', 'email_exists'],
  ['email_exists', 'email_exists'],
  ['weak_password', 'weak_password'],
  ['same_password', 'same_password'],
  // Un código mal escrito y uno caducado dan el mismo error en el servidor, así que se tratan igual.
  ['otp_expired', 'invalid_code'],
  ['over_email_send_rate_limit', 'rate_limited'],
  ['over_request_rate_limit', 'rate_limited'],
  ['session_expired', 'auth'],
  ['session_not_found', 'auth'],
]);

/** Traduce un error de Supabase Auth a un código de la app. */
export function classifyAuthError(error: AuthErrorLike): AuthErrorCode {
  const known = error.code === undefined ? undefined : BY_CODE.get(error.code);
  if (known !== undefined) {
    return known;
  }
  if (error.name === 'AuthRetryableFetchError') {
    return 'network';
  }
  if (error.name === 'AuthSessionMissingError') {
    return 'auth';
  }
  return error.status === 429 ? 'rate_limited' : 'unknown';
}
