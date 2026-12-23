import {
  AndroidImportance,
  SchedulableTriggerInputTypes,
  cancelScheduledNotificationAsync,
  getAllScheduledNotificationsAsync,
  scheduleNotificationAsync,
  setNotificationChannelAsync,
} from 'expo-notifications';
import { Platform } from 'react-native';

import { AppError } from '@/core/errors';

/**
 * Los recordatorios que suenan en ESTE móvil sin servidor ni conexión (T8.10, ADR 0079): avisos locales que se repiten cada día o cada semana.
 * No sabe qué recuerdan. Lo que garantiza, de la documentación de Expo (SDK 58) y del código del módulo instalado:
 *   - programar con un identificador que ya existe lo SUSTITUYE (misma alarma, nuevo contenido): repetir la lista entera no duplica nada;
 *   - el sistema los vuelve a poner al reiniciar el móvil y al actualizar la app, pero NO tras «Forzar detención»: por eso no basta con
 *     mirar cuáles siguen apuntados, hay que volver a programarlos al abrir la app;
 *   - sin el permiso de alarmas exactas (que evocoach no pide) la hora es aproximada.
 */

/** Un canal propio: en los ajustes del móvil se pueden silenciar los recordatorios sin tocar los avisos del profesional. */
export const REMINDER_CHANNEL_ID = 'reminders';

/** Lo que distingue a estos avisos de cualquier otro que la app programe: solo se cancelan los que lo llevan. */
const PREFIX = 'reminder:';

export type DeviceReminder = {
  /** Único dentro de la lista. */
  readonly id: string;
  readonly title: string;
  readonly body: string;
  readonly hour: number;
  readonly minute: number;
  /** 1 = lunes … 7 = domingo; `null` = todos los días. */
  readonly weekday: number | null;
  /** Lo que recibe la app al pulsarlo (`useNotificationTap`). No sale del móvil. */
  readonly data: Readonly<Record<string, string>>;
};

/** Expo cuenta los días de 1 = domingo a 7 = sábado. */
const toExpoWeekday = (isoWeekday: number): number => (isoWeekday % 7) + 1;

async function cancelExcept(keep: ReadonlySet<string>): Promise<void> {
  const scheduled = await getAllScheduledNotificationsAsync();
  for (const { identifier } of scheduled) {
    if (identifier.startsWith(PREFIX) && !keep.has(identifier)) {
      await cancelScheduledNotificationAsync(identifier);
    }
  }
}

async function schedule(reminder: DeviceReminder): Promise<void> {
  const time = {
    hour: reminder.hour,
    minute: reminder.minute,
    channelId: REMINDER_CHANNEL_ID,
  };
  await scheduleNotificationAsync({
    identifier: PREFIX + reminder.id,
    content: { title: reminder.title, body: reminder.body, data: { ...reminder.data } },
    trigger:
      reminder.weekday === null
        ? { type: SchedulableTriggerInputTypes.DAILY, ...time }
        : {
            type: SchedulableTriggerInputTypes.WEEKLY,
            weekday: toExpoWeekday(reminder.weekday),
            ...time,
          },
  });
}

/** Del fallo del módulo nativo solo se guarda su clase: el mensaje puede llevar datos del dispositivo. */
async function guarded(work: () => Promise<void>): Promise<void> {
  try {
    await work();
  } catch (error) {
    throw new AppError('push_unavailable', {
      source: 'unknown',
      name: error instanceof Error ? error.name : undefined,
    });
  }
}

/** Deja programados exactamente estos recordatorios: quita los que sobran y vuelve a programar todos los de la lista. */
export function replaceDeviceReminders(
  reminders: readonly DeviceReminder[],
  channelName: string,
): Promise<void> {
  return guarded(async () => {
    await cancelExcept(new Set(reminders.map((reminder) => PREFIX + reminder.id)));
    if (reminders.length === 0) {
      return;
    }
    if (Platform.OS === 'android') {
      await setNotificationChannelAsync(REMINDER_CHANNEL_ID, {
        name: channelName,
        importance: AndroidImportance.DEFAULT,
      });
    }
    for (const reminder of reminders) {
      await schedule(reminder);
    }
  });
}

/** Quita todos los recordatorios de este móvil. */
export function clearDeviceReminders(): Promise<void> {
  return guarded(() => cancelExcept(new Set()));
}
