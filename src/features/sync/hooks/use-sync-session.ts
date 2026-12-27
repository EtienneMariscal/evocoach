import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { AppState } from 'react-native';

import { AppError } from '@/core/errors';
import { logger } from '@/core/logging';
import {
  clearActiveSyncSession,
  clearSyncSessionOpener,
  setActiveSyncSession,
  setSyncSessionOpenFailed,
  setSyncSessionOpener,
  type SyncSession,
} from '@/core/offline';
import { startAppSyncSession } from '@/core/offline/runtime';
import { useSessionUser } from '@/features/auth';
import { useToast } from '@/features/feedback';

/**
 * Si la cola de `session` ya no tiene nada por enviar (`pending` o `sending`), vuelve a leer las consultas de la cuenta: lo que se ve
 * ya puede ser lo del servidor. Con algo por enviar no hace nada (releer traería el servidor SIN ello y pisaría lo que la persona
 * acaba de guardar). Las filas rechazadas para siempre (`failed`) no cuentan como pendientes. Lo usan el motor al vaciarse la cola
 * (`reconcileWhenDrained`) y la persona al descartar una fila a mano (T6.9): lo que se había enseñado como guardado ya no lo está.
 */
export async function invalidateWhenDrained(
  session: SyncSession,
  queryClient: QueryClient,
  userId: string,
): Promise<void> {
  const counts = await session.repository.counts();
  if (counts.pending + counts.sending === 0) {
    await queryClient.invalidateQueries({ predicate: (query) => query.queryKey[1] === userId });
  }
}

/**
 * Cuando la cola termina de enviar y se queda vacía, lo que se ve ya puede ser lo del servidor: se vuelven a leer las consultas
 * de la cuenta. Es el sitio donde se relee tras escribir con la outbox (T6.6, ADR 0002; el otro, descartar a mano una fila rechazada,
 * T6.9): releer antes (al acabar de guardar una marca, por ejemplo) traería el estado del servidor SIN ella y pisaría lo que la
 * persona acaba de hacer. Las filas rechazadas para siempre (`failed`) no cuentan como pendientes: se releen igual, y lo que enseñe
 * el servidor manda.
 */
export function reconcileWhenDrained(
  session: SyncSession,
  queryClient: QueryClient,
  userId: string,
): () => void {
  let sending = false;
  return session.engine.subscribe((state) => {
    if (state.phase === 'syncing') {
      sending = true;
      return;
    }
    if (!sending) {
      return;
    }
    sending = false;
    invalidateWhenDrained(session, queryClient, userId).catch((error: unknown) => {
      logger.warn('sync.reconcile_failed', error);
    });
  });
}

/**
 * Arranca la sincronización de la cuenta con sesión mientras esté montado (T6.6): abre su outbox, pone la sesión a disposición de
 * los repositorios (`enqueueSyncWrite`) y relee las consultas cuando la cola se vacía. Al irse la cuenta (cerrar sesión, cambiar de
 * cuenta) o desmontarse, la retira y la cierra: lo pendiente se conserva en el dispositivo hasta que vuelva a iniciar sesión (al
 * cerrar sesión a mano, `useGuardedSignOut` avisa de lo pendiente y deja elegir, T6.10).
 *
 * Si no se pudo abrir la base, se registra, se AVISA una vez (`local_storage`, con «Reintentar») y NO se da por perdida: se vuelve a
 * intentar al volver la app a primer plano, o con «Reintentar», o con la siguiente escritura (y una escritura hecha mientras se abre
 * espera a que termine, ver `enqueueSyncWrite`). Si el reintento también falla, esa escritura da `local_storage`. Si la base se abrió
 * pero hubo que empezar una nueva porque no se podía leer (`recreated`), se avisa de que lo que no se había enviado se perdió.
 */
export function useSyncSession(): void {
  const userId = useSessionUser()?.id;
  const queryClient = useQueryClient();
  const { showError } = useToast();

  useEffect(() => {
    if (userId === undefined) {
      return undefined;
    }
    let cancelled = false;
    let started: SyncSession | null = null;
    let opening: Promise<void> | null = null;
    let warnedOpenFailure = false;
    let stopReconciling = (): void => undefined;

    // Abre la sesión si no está abierta; las llamadas a la vez comparten la apertura y una que falló se puede volver a pedir.
    // `manual` es que la persona lo pidió con «Reintentar»: si vuelve a fallar se le dice siempre; los intentos automáticos
    // (primer plano) solo avisan la primera vez.
    const open = (manual = false): Promise<void> => {
      if (started !== null || cancelled) {
        return Promise.resolve();
      }
      opening ??= startAppSyncSession(userId)
        .then(
          (session) => {
            if (cancelled) {
              void session.stop();
              return;
            }
            started = session;
            setActiveSyncSession(session);
            stopReconciling = reconcileWhenDrained(session, queryClient, userId);
            if (session.recreated) {
              showError(new AppError('local_data_reset'));
            }
          },
          (error: unknown) => {
            logger.error('sync.start_failed', error);
            if (cancelled) {
              return;
            }
            // La insignia y la pantalla de pendientes lo enseñan mientras dure, aunque el aviso ya se haya cerrado.
            setSyncSessionOpenFailed(userId);
            if (manual || !warnedOpenFailure) {
              // Los intentos automáticos avisan una sola vez por montaje: volver a primer plano con el disco aún roto no debe
              // avisar cada vez. Quien pulsa «Reintentar» espera una respuesta, y la tiene aunque ya se avisara antes.
              warnedOpenFailure = true;
              showError(new AppError('local_storage'), {
                onRetry: () => {
                  void open(true);
                },
              });
            }
          },
        )
        .finally(() => {
          opening = null;
        });
      return opening;
    };
    const opener = { userId, open };
    setSyncSessionOpener(opener);
    void open();

    // Una apertura fallida no espera a una escritura: al volver la app a primer plano se vuelve a intentar (sin efecto si ya abrió).
    const appState = AppState.addEventListener('change', (status) => {
      if (status === 'active') {
        void open();
      }
    });

    return () => {
      cancelled = true;
      appState.remove();
      clearSyncSessionOpener(opener);
      stopReconciling();
      if (started !== null) {
        clearActiveSyncSession(started);
        void started.stop();
      }
    };
  }, [userId, queryClient, showError]);
}
