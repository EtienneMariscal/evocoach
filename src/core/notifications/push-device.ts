import Constants from 'expo-constants';
import {
  AndroidImportance,
  getExpoPushTokenAsync,
  getPermissionsAsync,
  requestPermissionsAsync,
  setNotificationChannelAsync,
} from 'expo-notifications';
import { Linking, Platform } from 'react-native';

import { AppError, type AppErrorCause } from '@/core/errors';

import { toPushPermission, type PushPermission } from '@/core/utils/push-permission';

/**
 * El adaptador de los avisos push del dispositivo (T8.5, ADR 0074): el permiso, el canal de Android y el token de Expo, tras una
 * puerta que NO sabe qué es un cliente ni un profesional. Solo este fichero, `reminder-device.ts` y `notification-tap.ts` importan
 * `expo-notifications`; `domain/`, `hooks/` y `data/` no lo importan directamente (CLAUDE.md). Sin variante web: la web es la landing (ADR 0019).
 *
 * Lo que garantiza, de la documentación de Expo (SDK 58) y del código del módulo instalado:
 *   - en Android 13 o posterior el diálogo del permiso no sale hasta que existe al menos un canal, y el token se pide DESPUÉS de crearlo:
 *     por eso `ensureChannel` va antes de las dos cosas (crear un canal que ya existe solo puede cambiar su nombre y su descripción);
 *   - el módulo declara `POST_NOTIFICATIONS` en su manifiesto: la app no declara nada más;
 *   - el token necesita el `projectId` de EAS (`extra.eas.projectId`, `app.json`) y, en Android, un proyecto de Firebase en la build
 *     (T8.6): sin él `getExpoPushTokenAsync` rechaza y aquí sale como `push_unavailable`.
 */

/** El canal por el que llegan los avisos de evocoach. Es también el `defaultChannel` del plugin (`app.json`) y el `channelId` de `send-push` (T8.7). */
export const PUSH_CHANNEL_ID = 'default';

export type PushPlatform = 'android' | 'ios';

/** El dispositivo tal como se registra en el servidor. */
export type PushDevice = { readonly token: string; readonly platform: PushPlatform };

/** De un fallo del módulo nativo solo se guarda su clase: el mensaje puede llevar rutas o identificadores del dispositivo. */
function causeOf(error: unknown): AppErrorCause {
  return { source: 'unknown', name: error instanceof Error ? error.name : undefined };
}

async function ensureChannel(channelName: string): Promise<void> {
  if (Platform.OS !== 'android') {
    return;
  }
  await setNotificationChannelAsync(PUSH_CHANNEL_ID, {
    name: channelName,
    importance: AndroidImportance.DEFAULT,
  });
}

/** El estado actual del permiso, sin preguntar nada. */
export async function getPushPermission(): Promise<PushPermission> {
  try {
    return toPushPermission(await getPermissionsAsync());
  } catch (error) {
    throw new AppError('push_unavailable', causeOf(error));
  }
}

/**
 * Pide el permiso en el momento en que la pantalla ya ha dicho para qué (`channelName` es el nombre del canal que verá la persona en los
 * ajustes del móvil, ya traducido). Si el sistema ya no deja preguntar no intenta el diálogo: dice `blocked` y la pantalla manda a los ajustes.
 */
export async function requestPushPermission(channelName: string): Promise<PushPermission> {
  try {
    await ensureChannel(channelName);
    const current = toPushPermission(await getPermissionsAsync());
    if (current === 'granted' || current === 'blocked') {
      return current;
    }
    return toPushPermission(await requestPermissionsAsync());
  } catch (error) {
    throw new AppError('push_unavailable', causeOf(error));
  }
}

/** El token de Expo de este dispositivo y su plataforma. Lanza `push_unavailable` si el sistema no lo da (sin red, sin Firebase…). */
export async function getPushDevice(channelName: string): Promise<PushDevice> {
  const extra: unknown = Constants.expoConfig?.extra;
  const eas = typeof extra === 'object' && extra !== null && 'eas' in extra ? extra.eas : null;
  const projectId =
    typeof eas === 'object' && eas !== null && 'projectId' in eas ? eas.projectId : null;
  if (typeof projectId !== 'string' || projectId === '') {
    throw new AppError('push_unavailable', { source: 'unknown', name: 'MissingProjectId' });
  }
  if (Platform.OS !== 'android' && Platform.OS !== 'ios') {
    throw new AppError('push_unavailable', { source: 'unknown', name: 'UnsupportedPlatform' });
  }
  try {
    await ensureChannel(channelName);
    const { data } = await getExpoPushTokenAsync({ projectId });
    return { token: data, platform: Platform.OS };
  } catch (error) {
    throw new AppError('push_unavailable', causeOf(error));
  }
}

/** Abre los ajustes de evocoach en el sistema (de ahí se activan los avisos cuando el permiso está bloqueado). */
export function openNotificationSettings(): Promise<void> {
  return Linking.openSettings();
}
