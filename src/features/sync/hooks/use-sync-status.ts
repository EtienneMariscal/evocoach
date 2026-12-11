import { useMemo } from 'react';

import type { OutboxStatus, SyncPhase, SyncSession } from '@/core/offline';

import { syncStatus, type SyncStatus } from '../domain/sync-status';
import { useQueueValue } from './use-queue-value';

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
 * (`syncStatus`). Se actualiza solo. `null` mientras no se puede saber (sin cuenta, o la sesión de sincronización aún se abre).
 */
export function useSyncStatus(): SyncStatus | null {
  const summary = useQueueValue(readSummary, sameSummary);
  return useMemo(
    () => (summary === null ? null : syncStatus(summary.phase, summary.counts)),
    [summary],
  );
}
