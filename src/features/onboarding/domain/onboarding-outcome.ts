import type { AppErrorCode } from '@/core/errors';

/**
 * El resultado de una acción del alta: bien (con lo que devuelva), o el código del fallo. El código es de la app
 * (`errors:<código>` en i18n, ver `@/core/errors`): la pantalla enseña siempre su texto, nunca el mensaje del servidor (el
 * de una restricción repite la fila entera, con el nombre).
 */
export type OnboardingOutcome<T extends object = object> =
  ({ readonly ok: true } & T) | { readonly ok: false; readonly error: AppErrorCode };

const INVITATION_ERRORS: ReadonlySet<AppErrorCode> = new Set([
  'invitation_invalid',
  'invitation_expired',
  'already_linked',
]);

/** `true` cuando el fallo es del código de invitación: la salida es probar con otro, no reintentar. */
export function isInvitationError(code: AppErrorCode): boolean {
  return INVITATION_ERRORS.has(code);
}
