import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useRef, useState } from 'react';
import { Alert } from 'react-native';

import { useTranslation } from '@/core/i18n';
import { AppError } from '@/core/errors';
import { logger } from '@/core/logging';
import { getActiveSyncSession, type SyncSession } from '@/core/offline';
import { useSessionUser } from '@/features/auth';
import { useToast } from '@/features/feedback';

import { invalidateWhenDrained } from './use-sync-session';

/** Lo que la persona puede hacer desde la pantalla de pendientes (T6.9). */
export type PendingSyncActions = {
  /** Lo que se está haciendo: `'sync'` (el botón general) o el id de la fila. `null` si nada. Solo se hace una cosa a la vez. */
  readonly busy: string | null;
  /** «Sincronizar ahora»: quita las esperas y envía. Si no se puede llegar al servidor, lo avisa. */
  syncNow(): Promise<void>;
  /** Reintenta una fila rechazada: vuelve a la cola como nueva y se manda enviar. */
  retry(id: string): Promise<void>;
  /** Pide confirmación y, si la persona la da, descarta una fila rechazada: NO llegará al servidor. */
  discard(id: string): Promise<void>;
};

/**
 * Las acciones de la pantalla de pendientes (T6.9, ADR 0002). Cada una usa la sesión de sincronización de la cuenta: sin ella (aún
 * se abre, o falló la base) avisa con `local_storage`. Un fallo se avisa con el texto de su código (nunca el mensaje del servidor
 * ni el contenido de la fila). Solo hay una acción en curso a la vez: las demás se ignoran hasta que acabe.
 *
 * Tras descartar una fila, si ya no queda nada por enviar se vuelven a leer las consultas de la cuenta: lo que se había enseñado como
 * guardado (una casilla marcada, un peso) ya no lo está. Si aún queda algo por enviar lo hará `SyncHost` al vaciarse la cola.
 */
export function usePendingSyncActions(): PendingSyncActions {
  const { t } = useTranslation(['sync']);
  const userId = useSessionUser()?.id;
  const queryClient = useQueryClient();
  const { showError } = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const running = useRef(false);

  const perform = useCallback(
    async (key: string, work: (session: SyncSession, userId: string) => Promise<void>) => {
      if (running.current) {
        return;
      }
      const session = userId === undefined ? null : getActiveSyncSession(userId);
      if (userId === undefined || session === null) {
        showError(new AppError('local_storage'));
        return;
      }
      running.current = true;
      setBusy(key);
      try {
        await work(session, userId);
      } catch (error) {
        logger.warn('sync.pending_action_failed', error);
        showError(error);
      } finally {
        running.current = false;
        setBusy(null);
      }
    },
    [userId, showError],
  );

  const syncNow = useCallback(
    () =>
      perform('sync', async (session) => {
        const summary = await session.syncNow();
        if (summary.outcome === 'held') {
          throw new AppError('network');
        }
        if (summary.outcome === 'error') {
          throw new AppError('local_storage');
        }
      }),
    [perform],
  );

  const retry = useCallback(
    (id: string) =>
      perform(id, async (session) => {
        await session.retry(id);
      }),
    [perform],
  );

  const discard = useCallback(
    (id: string) =>
      new Promise<void>((resolve) => {
        Alert.alert(t('sync:discard.title'), t('sync:discard.message'), [
          { text: t('sync:discard.cancel'), style: 'cancel', onPress: () => resolve() },
          {
            text: t('sync:discard.confirm'),
            style: 'destructive',
            onPress: () => {
              void perform(id, async (session, account) => {
                const result = await session.discard(id);
                if (result.kind === 'removed') {
                  await invalidateWhenDrained(session, queryClient, account);
                }
              }).then(resolve);
            },
          },
        ]);
      }),
    [perform, queryClient, t],
  );

  return { busy, syncNow, retry, discard };
}
