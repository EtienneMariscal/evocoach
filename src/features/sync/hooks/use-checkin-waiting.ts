import type { SyncSession } from '@/core/offline';

import { describeEntry } from '../domain/queue-entry';
import { useQueueValue } from './use-queue-value';

/** Uno que el servidor rechazó no cuenta: no va a salir solo, y ya lo enseña «Pendiente de sincronizar». */
async function readWaiting(session: SyncSession): Promise<boolean> {
  const entries = await session.repository.list();
  return entries.some(
    (entry) => entry.status !== 'failed' && describeEntry(entry).title === 'checkin',
  );
}

/** ¿Hay un check-in enviado que aún espera en el dispositivo a llegar al servidor? */
export function useCheckinWaiting(): boolean {
  return useQueueValue(readWaiting) === true;
}
