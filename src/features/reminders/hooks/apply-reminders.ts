import {
  clearDeviceReminders,
  getPushPermission,
  replaceDeviceReminders,
  type DeviceReminder,
} from '@/core/notifications';

/**
 * Lleva los recordatorios al móvil, UNA operación detrás de otra (T8.10, ADR 0079): programar y quitar son varias llamadas al sistema y dos a
 * la vez dejarían avisos sueltos; así, lo que se quita al cerrar la sesión se quita después de lo que se estuviera programando.
 */

type Wanted = { readonly reminders: readonly DeviceReminder[]; readonly channelName: string };

let queue: Promise<void> = Promise.resolve();
/** Lo último que se pidió tener, y lo que se programó en este arranque de la app (`null` = nada seguro). */
let wanted: Wanted | null = null;
let applied: string | null = null;

function enqueue(work: () => Promise<void>): Promise<void> {
  const run = queue.then(work);
  queue = run.catch(() => undefined);
  return run;
}

function applyWanted(): Promise<void> {
  return enqueue(async () => {
    if (wanted === null) {
      return;
    }
    const { reminders, channelName } = wanted;
    const key = JSON.stringify(reminders);
    // Sin permiso no sonarían. Se vuelve a intentar al volver a la app o al activarlo.
    if (key === applied || (await getPushPermission()) !== 'granted') {
      return;
    }
    applied = null;
    await replaceDeviceReminders(reminders, channelName);
    applied = key;
  });
}

/**
 * Pide que el móvil tenga exactamente estos recordatorios. El primer intento de cada arranque los programa TODOS aunque no hayan cambiado: el
 * sistema los borra si la persona fuerza la detención de la app. Después, solo si cambian.
 */
export function applyReminders(
  reminders: readonly DeviceReminder[],
  channelName: string,
): Promise<void> {
  wanted = { reminders, channelName };
  return applyWanted();
}

/** Vuelve a intentar lo último pedido: para cuando se acaba de dar el permiso. */
export const reapplyReminders = applyWanted;

/** Quita los recordatorios del móvil y olvida lo pedido: son de una cuenta que ya no está. */
export function clearReminders(): Promise<void> {
  wanted = null;
  return enqueue(async () => {
    applied = null;
    await clearDeviceReminders();
  });
}
