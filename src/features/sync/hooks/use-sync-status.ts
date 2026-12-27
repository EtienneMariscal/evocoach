import { useMemo } from 'react';

import type { OutboxStatus, SyncPhase, SyncSession } from '@/core/offline';

import { syncStatus, type SyncStatus } from '../domain/sync-status';
import { useQueueReading } from './use-queue-value';

type Summary = { readonly phase: SyncPhase; readonly counts: Record<OutboxStatus, number> };

/** La fase se lee DESPUÉS de contar: si cambió mientras se contaba, es la más reciente (y el cambio avisa de nuevo). */
async function readSummary(session: SyncSession): Promise<Summary> {
  const counts = await session.repository.counts();
  return { phase: session.engine.getState().phase, counts };
}

function sameSummary(a: Summary, b: Summary): boolean {
  return (
    a.phase === b.phase &&
    a.counts.pending === b.counts.pending &&
    a.counts.sending === b.counts.sending &&
    a.counts.failed === b.counts.failed
  );
}

/**
 * El estado de la sincronización de la cuenta con sesión (T6.9): el de la cola de escrituras del dispositivo y la fase del motor
 * (`syncStatus`). Se actualiza solo. `status` es `null` mientras no se puede saber (sin cuenta, o la sesión de sincronización aún se
 * abre) y también si `failed`: los registros del dispositivo no se pudieron abrir o leer.
 */
export function useSyncStatus(): { readonly status: SyncStatus | null; readonly failed: boolean } {
  const { value: summary, failed } = useQueueReading(readSummary, sameSummary);
  const status = useMemo(
    () => (summary === null ? null : syncStatus(summary.phase, summary.counts)),
    [summary],
  );
  return { status, failed };
}
