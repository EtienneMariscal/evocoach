import { useMemo } from 'react';

import type { OutboxEntry, SyncPhase, SyncSession } from '@/core/offline';

import { orderForDisplay } from '../domain/queue-entry';
import { syncStatus, type SyncStatus } from '../domain/sync-status';
import { useQueueReading, type QueueReading } from './use-queue-value';

type Listing = { readonly phase: SyncPhase; readonly entries: readonly OutboxEntry[] };

async function readListing(session: SyncSession): Promise<Listing> {
  const entries = await session.repository.list();
  return { phase: session.engine.getState().phase, entries };
}

export type QueueEntries = {
  /** Las escrituras guardadas en el dispositivo: las rechazadas primero y luego el resto, por antigüedad. */
  readonly entries: readonly OutboxEntry[];
  readonly status: SyncStatus;
};

/**
 * La cola de escrituras de la cuenta tal como la enseña la pantalla de pendientes (T6.9), con el estado que resulta de ella. Se
 * actualiza sola. `value` es `null` mientras no se puede saber (sin cuenta, o la sesión de sincronización aún se abre) y también si
 * `failed`: los registros del dispositivo no se pudieron abrir o leer (`retry` lo vuelve a intentar).
 */
export function useQueueEntries(): QueueReading<QueueEntries> {
  const { value: listing, failed, retry } = useQueueReading(readListing);
  const value = useMemo(() => {
    if (listing === null) {
      return null;
    }
    const counts = { pending: 0, sending: 0, failed: 0 };
    for (const entry of listing.entries) {
      counts[entry.status] += 1;
    }
    return {
      entries: orderForDisplay(listing.entries),
      status: syncStatus(listing.phase, counts),
    };
  }, [listing]);
  return { value, failed, retry };
}
