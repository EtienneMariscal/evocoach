import {
  skipToken,
  useQuery,
  useQueryClient,
  type QueryClient,
  type QueryKey,
} from '@tanstack/react-query';
import { useFocusEffect } from 'expo-router';
import { useCallback } from 'react';

import type { ClientSnapshot } from '@contracts/sync';

import { hasPendingSyncWrites } from '@/core/offline';
import { logger } from '@/core/logging';
import { useSessionUser } from '@/features/auth';

import { clientCheckinRepository } from '../data/client-checkin-repository';
import { pendingCheckinFromSnapshot } from '../data/pending-checkin-row';
import type { PendingCheckin } from '../domain/pending-checkin';
import { pendingCheckinKey } from './use-checkins';

/**
 * Lo que dice el servidor, SALVO que la cola tenga algo sin enviar y la caché ya tenga el dato: entonces vale lo local. Un check-in
 * recién enviado todavía no está «enviado» en el servidor: leerlo traería el check-in como pendiente y el formulario volvería a
 * aparecer. Cuando la cola se vacía, `SyncHost` relee todo y manda lo del servidor. Es la misma regla que la de los entrenos
 * (`use-workout-session`).
 */
async function readUnlessPending(
  queryClient: QueryClient,
  userId: string,
  queryKey: QueryKey,
  read: () => Promise<PendingCheckin | null>,
): Promise<PendingCheckin | null> {
  const cached = queryClient.getQueryData<PendingCheckin | null>(queryKey);
  if (cached !== undefined && (await hasPendingSyncWrites(userId))) {
    return cached;
  }
  return read();
}

/**
 * El check-in que el cliente tiene por responder (T7.9, ADR 0066), o `null` si no tiene ninguno: el pendiente más reciente de su
 * vínculo activo. Sin sesión no hay consulta. Mientras la cola tenga algo sin enviar, lo que ya está en la caché no se vuelve a leer
 * (ver `readUnlessPending`).
 */
export function usePendingCheckin() {
  const userId = useSessionUser()?.id;
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: pendingCheckinKey(userId ?? ''),
    queryFn:
      userId === undefined
        ? skipToken
        : () =>
            readUnlessPending(queryClient, userId, pendingCheckinKey(userId), () =>
              clientCheckinRepository.pending(userId),
            ),
  });
}

/**
 * Vuelve a leer el check-in cada vez que la pestaña recupera el foco: las pestañas siguen montadas al cambiar de una a otra, y sin
 * esto el cliente no vería el check-in que acaba de crearse el servidor (el job de las 08:00) hasta reiniciar la app. No reinicia
 * una lectura que ya está en curso.
 */
export function useRefreshPendingCheckinOnFocus() {
  const userId = useSessionUser()?.id;
  const queryClient = useQueryClient();
  useFocusEffect(
    useCallback(() => {
      if (userId !== undefined) {
        void queryClient.invalidateQueries(
          { queryKey: pendingCheckinKey(userId) },
          { cancelRefetch: false },
        );
      }
    }, [userId, queryClient]),
  );
}

/**
 * Pone en la caché el check-in pendiente que trae el snapshot (T6.8): así, sin red, la pestaña ya lo tiene y se puede responder.
 * Vale también `null` (no hay ninguno). No pisa una consulta leída desde `readAfter` (el momento en que se empezó a pedir el
 * snapshot): una lectura posterior puede traer algo más reciente. Un check-in que no tiene la forma esperada no se siembra (la
 * pestaña lo leerá del servidor). Da si sembró algo.
 */
export function seedPendingCheckin(
  queryClient: QueryClient,
  userId: string,
  snapshot: Pick<ClientSnapshot, 'checkin'>,
  readAfter: number,
): boolean {
  const queryKey = pendingCheckinKey(userId);
  const state = queryClient.getQueryState(queryKey);
  if (state !== undefined && state.dataUpdatedAt >= readAfter) {
    return false;
  }
  let pending: PendingCheckin | null;
  try {
    pending = pendingCheckinFromSnapshot(snapshot.checkin);
  } catch (error) {
    logger.warn('checkins.seed_failed', error);
    return false;
  }
  queryClient.setQueryData<PendingCheckin | null>(queryKey, pending);
  return true;
}
