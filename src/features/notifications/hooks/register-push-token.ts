import { AppError } from '@/core/errors';
import { logger } from '@/core/logging';
import { getPushDevice } from '@/core/notifications';

import { isExpoPushToken } from '../domain/push-token';
import { pushTokensRepository } from '../data/push-tokens-repository';
import { usePushRegistration } from './push-registration-store';

/** Lo más que se espera al revocar el token al cerrar la sesión: cerrar la sesión no puede quedarse colgado por una red mala. */
export const REVOKE_TIMEOUT_MS = 3000;

/** Lo más que se espera a que el sistema dé el token y el servidor lo registre: una petición colgada no puede bloquear los reintentos. */
export const REGISTER_TIMEOUT_MS = 30_000;

let inFlight: { readonly userId: string; readonly promise: Promise<void> } | null = null;

/** Lo que tarde `work` hasta `ms`; pasado ese tiempo rechaza como `network` (y `work` sigue por su cuenta, sin que nadie lo espere). */
async function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          reject(new AppError('network', { source: 'unknown', name: 'Timeout' }));
        }, ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

async function fetchAndRegister(channelName: string) {
  const device = await getPushDevice(channelName);
  if (!isExpoPushToken(device.token)) {
    throw new AppError('push_unavailable', { source: 'unknown', name: 'InvalidToken' });
  }
  await pushTokensRepository.register(device);
  return device;
}

async function run(userId: string, channelName: string): Promise<void> {
  const store = usePushRegistration.getState();
  store.begin(userId);
  try {
    const device = await withTimeout(fetchAndRegister(channelName), REGISTER_TIMEOUT_MS);
    // Si la sesión cambió mientras se registraba, `succeed` no hace nada (el almacén ya es de otra cuenta); el token que quedó en el servidor
    // lo reasigna `register_push_token` a quien entre después en este móvil.
    usePushRegistration.getState().succeed(userId, device.token);
  } catch (error) {
    usePushRegistration.getState().fail(userId);
    throw error;
  }
}

/**
 * Registra el token de este dispositivo para `userId` (T8.5, ADR 0074). Solo hay un registro a la vez por cuenta: una segunda llamada
 * mientras otra va en curso espera a la misma. Lanza `AppError` si no se pudo (`push_unavailable` si el sistema no da el token; el resto, del
 * servidor); el estado queda en `usePushRegistration`.
 */
export function registerPushToken(userId: string, channelName: string): Promise<void> {
  if (inFlight?.userId === userId) {
    return inFlight.promise;
  }
  const promise = run(userId, channelName).finally(() => {
    if (inFlight?.promise === promise) {
      inFlight = null;
    }
  });
  inFlight = { userId, promise };
  return promise;
}

/**
 * Si aún hay un registro en curso (se cierra la sesión justo al entrar o al activar los avisos), espera a que termine: si no, ese token se
 * registraría DESPUÉS de la revocación y se quedaría activo. Revoca el token que haya quedado registrado, si hay alguno.
 */
async function revokeOnceRegistered(): Promise<void> {
  await inFlight?.promise.catch(() => undefined);
  const { token } = usePushRegistration.getState();
  if (token !== null) {
    await pushTokensRepository.revoke(token);
  }
}

/**
 * Revoca en el servidor el token que esta cuenta registró en este arranque. Es lo que se hace ANTES de cerrar la sesión (después ya no hay
 * quién autorice la escritura). Nunca lanza ni espera más de `REVOKE_TIMEOUT_MS`: sin red, el token queda activo en el servidor y lo
 * recoge quien entre después en el mismo móvil (`register_push_token` lo reasigna). Si la revocación falla, el almacén CONSERVA el token y
 * su estado (el dispositivo sigue registrado: un cierre de sesión que falle después se puede repetir y volver a revocar). Solo cuando el
 * servidor lo confirma pasa a «revoked», y el anfitrión ya no lo vuelve a registrar mientras tanto. Sin token ni registro en curso no hace nada.
 */
export async function revokeRegisteredPushToken(): Promise<void> {
  if (inFlight === null && usePushRegistration.getState().token === null) {
    return;
  }
  try {
    await withTimeout(revokeOnceRegistered(), REVOKE_TIMEOUT_MS);
  } catch (error) {
    logger.warn('notifications.revoke_failed', error);
    return;
  }
  usePushRegistration.getState().revoked();
}
