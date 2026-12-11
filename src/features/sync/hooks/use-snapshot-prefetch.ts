import { onlineManager, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { AppState } from 'react-native';

import { logger } from '@/core/logging';
import { useSessionUser } from '@/features/auth';

import { shouldFetchSnapshot } from '../domain/snapshot';
import { isOfflineError, prefetchSnapshot } from './prefetch-snapshot';

/**
 * Deja la caché de la cuenta con sesión lista para abrir sin red (T6.8, ADR 0002 «Actualización (T6.8)»): pide el snapshot del
 * cliente (`prefetchSnapshot`) al montarse, cuando la app vuelve a primer plano y cuando vuelve la red. Va en `SyncHost`
 * (zona del cliente): el profesional edita siempre con conexión y no necesita snapshot.
 *   - Una petición a la vez (single-flight): un aviso que llega con otra en curso se descarta; no se encadena.
 *   - Entre dos intentos pasan al menos `SNAPSHOT_MIN_INTERVAL_MS` (el primer plano y la red pueden avisar varias veces seguidas),
 *     salvo tras un fallo por falta de red: lo que se quiere es repetir en cuanto vuelva, no esperar.
 *   - NO se dispara al vaciarse la cola: ahí `SyncHost` ya relee las consultas de la cuenta (`reconcileWhenDrained`).
 * Un fallo se registra y se deja: leer del servidor sigue siendo posible y la caché que había no se toca.
 */
export function useSnapshotPrefetch(): void {
  const userId = useSessionUser()?.id;
  const queryClient = useQueryClient();

  useEffect(() => {
    if (userId === undefined) {
      return undefined;
    }
    let cancelled = false;
    let running = false;
    let lastAttemptAt: number | null = null;

    const run = (): void => {
      const now = Date.now();
      if (running || !shouldFetchSnapshot(lastAttemptAt, now)) {
        return;
      }
      running = true;
      lastAttemptAt = now;
      prefetchSnapshot(queryClient, userId, { isCancelled: () => cancelled })
        .then(
          (result) => {
            if (!result.cancelled) {
              logger.debug('snapshot.refreshed', { count: result.days });
            }
          },
          (error: unknown) => {
            if (isOfflineError(error)) {
              // Sin red no se gastó nada: el siguiente aviso (la red de vuelta, el primer plano) puede probar enseguida.
              lastAttemptAt = null;
              logger.debug('snapshot.offline');
            } else {
              logger.warn('snapshot.failed', error);
            }
          },
        )
        .finally(() => {
          running = false;
        });
    };

    run();
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        run();
      }
    });
    const unsubscribeOnline = onlineManager.subscribe((online) => {
      if (online) {
        run();
      }
    });

    return () => {
      cancelled = true;
      appState.remove();
      unsubscribeOnline();
    };
  }, [userId, queryClient]);
}
