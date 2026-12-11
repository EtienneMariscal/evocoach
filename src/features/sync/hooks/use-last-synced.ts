import { skipToken, useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';

import { useSessionUser } from '@/features/auth';

import { lastSyncedAt } from '../domain/queue-entry';
import { parseSnapshotMeta } from '../domain/snapshot';
import { snapshotMetaKey } from './prefetch-snapshot';

/** De lo guardado, solo cuándo se leyó: una función del módulo (estable) para que `useQuery` no la recalcule en cada pintado. */
function selectFetchedAt(data: unknown): string | null {
  return parseSnapshotMeta(data)?.fetchedAt ?? null;
}

/**
 * Cuándo se leyó por última vez el snapshot completo del servidor (T6.8: planes al día, registros de ±7 días), que es la «Última
 * sincronización» que se enseña (T6.9). Sale del apunte `['sync', cuenta, 'snapshot']` de la caché de consultas, que se persiste:
 * sobrevive a cerrar la app. `null` si aún no se ha leído ninguno (o lo guardado no se entiende). Solo lee: sin función de lectura
 * (`skipToken`, que desactiva la consulta), así que cuando `SyncHost` invalida las consultas de la cuenta al vaciarse la cola esta no se
 * intenta pedir ni pasa a error.
 */
export function useLastSynced(): Date | null {
  const userId = useSessionUser()?.id ?? '';
  const { data } = useQuery({
    queryKey: snapshotMetaKey(userId),
    queryFn: skipToken,
    select: selectFetchedAt,
  });
  return useMemo(() => lastSyncedAt(data), [data]);
}
