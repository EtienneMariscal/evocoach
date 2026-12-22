import type { PushPermission } from '@/core/utils/push-permission';

/**
 * Qué enseña la tarjeta de avisos de los ajustes (T8.5, ADR 0074). TypeScript puro.
 *   - `loading`     aún no se sabe cómo está el permiso;
 *   - `unavailable` el sistema no dejó leerlo: la tarjeta no se enseña;
 *   - `ask`         sin permiso y se puede pedir (nunca preguntado, o negado una vez en Android 13): botón «Activar avisos»;
 *   - `settings`    bloqueado: solo se activa desde los ajustes del móvil;
 *   - `activating`  con permiso, registrando este dispositivo;
 *   - `on`          con permiso y el dispositivo registrado;
 *   - `failed`      con permiso, pero el registro falló (sin red, sin Firebase…): se puede reintentar.
 */
export type PushCardView =
  'loading' | 'unavailable' | 'ask' | 'settings' | 'activating' | 'on' | 'failed';

/** El permiso tal como lo conoce la pantalla: leído, o aún sin leer, o ilegible. */
export type PushPermissionState = PushPermission | 'loading' | 'unavailable';

/** Cómo va el registro del token de este dispositivo en el servidor. `revoked`: se revocó al cerrar la sesión. */
export type PushRegistrationStatus = 'idle' | 'registering' | 'registered' | 'failed' | 'revoked';

export function pushCardView(
  permission: PushPermissionState,
  registration: PushRegistrationStatus,
): PushCardView {
  switch (permission) {
    case 'loading':
      return 'loading';
    case 'unavailable':
      return 'unavailable';
    case 'blocked':
      return 'settings';
    case 'undetermined':
    case 'denied':
      return 'ask';
    case 'granted':
      if (registration === 'registered') {
        return 'on';
      }
      // `revoked` con la sesión aún abierta es un cierre de sesión que falló tras revocar el token: se puede volver a registrar.
      return registration === 'failed' || registration === 'revoked' ? 'failed' : 'activating';
  }
}
