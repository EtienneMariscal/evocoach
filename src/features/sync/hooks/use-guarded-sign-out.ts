import { useCallback, useRef, useState } from 'react';
import { Alert, type AlertButton } from 'react-native';

import { AppError } from '@/core/errors';
import { useTranslation } from '@/core/i18n';
import { logger } from '@/core/logging';
import { getActiveSyncSession } from '@/core/offline';
import { discardLocalQueue } from '@/core/offline/runtime';
import { useSessionUser, useSignOutAction, type SignOutOptions } from '@/features/auth';
import { useToast } from '@/features/feedback';
import { revokeRegisteredPushToken } from '@/features/notifications';

import { planSignOut, type SignOutPlan } from '../domain/sign-out';

type Choice = 'cancel' | 'sync' | 'keep' | 'discard';

/**
 * Cerrar sesión sin perder registros sin enviar (T6.10, ADR 0002, plan §3.5): si la cuenta tiene escrituras guardadas en el
 * dispositivo que aún no están en el servidor, AVISA y deja elegir (enviar y cerrar, descartar y cerrar, o cancelar; con la sesión
 * caducada, conservarlas y cerrar). Sin sesión de sincronización de la cuenta (el profesional no tiene cola, o la base no abrió) cierra
 * la sesión tal cual, sin tocar ningún fichero.
 *
 * Al cerrar la sesión la cola local se BORRA (con su clave) salvo que la persona elija conservarla: lo que guarda es suyo y no debe
 * quedar en el móvil de la siguiente. Se borra DESPUÉS de cerrar la sesión (si cerrarla falla, no se pierde nada) y con la sesión de
 * sincronización parada.
 */
export function useGuardedSignOut() {
  const { t } = useTranslation(['sync']);
  const userId = useSessionUser()?.id;
  const { run: signOutAction, pending } = useSignOutAction();
  // Antes de cerrar la sesión de verdad se revoca el token de los avisos de este dispositivo (T8.5): después ya no habría quien autorice
  // la escritura. Es del mejor esfuerzo y con tope de tiempo: sin red, el token queda activo y lo recoge quien entre después.
  const signOut = useCallback(
    (options: SignOutOptions = {}): Promise<void> =>
      signOutAction({ beforeSignOut: revokeRegisteredPushToken, ...options }),
    [signOutAction],
  );
  const { showError } = useToast();
  const [busy, setBusy] = useState(false);
  const running = useRef(false);

  const ask = useCallback(
    (plan: Extract<SignOutPlan, { kind: 'ask' }>, paused: boolean): Promise<Choice> =>
      new Promise<Choice>((resolve) => {
        const buttons: AlertButton[] = [
          { text: t('sync:signOut.cancel'), style: 'cancel', onPress: () => resolve('cancel') },
        ];
        if (plan.offer !== null) {
          const offer = plan.offer;
          buttons.push({
            // Dos llamadas literales y no `t(cond ? a : b)`: `i18n:check` solo ve las claves escritas tal cual.
            text: offer === 'sync' ? t('sync:signOut.sync') : t('sync:signOut.keep'),
            onPress: () => resolve(offer),
          });
        }
        buttons.push({
          text: t('sync:signOut.discard'),
          style: 'destructive',
          onPress: () => resolve('discard'),
        });
        Alert.alert(
          t('sync:signOut.title'),
          paused
            ? t('sync:signOut.messagePaused', { count: plan.count })
            : t('sync:signOut.message', { count: plan.count }),
          buttons,
          // Tocar fuera del aviso (o el botón atrás de Android) es cancelar: nunca cierra la sesión ni descarta nada.
          { cancelable: true, onDismiss: () => resolve('cancel') },
        );
      }),
    [t],
  );

  const attempt = useCallback(
    async function decide(account: string, syncTried: boolean): Promise<void> {
      const session = getActiveSyncSession(account);
      if (session === null) {
        await signOut();
        return;
      }
      const leave = (): Promise<void> =>
        signOut({ afterSignOut: () => discardLocalQueue(account) });
      let plan: SignOutPlan;
      try {
        plan = planSignOut(session.engine.getState().phase, await session.repository.counts(), {
          syncTried,
        });
      } catch (error) {
        // No se pueden contar: se cierra sin borrar nada (la cola, si la hay, se queda cifrada en el dispositivo).
        logger.warn('sync.count_failed', error);
        await signOut();
        return;
      }
      if (plan.kind === 'clean') {
        await leave();
        return;
      }
      const paused = session.engine.getState().phase === 'paused';
      const choice = await ask(plan, paused);
      if (choice === 'discard') {
        await leave();
      } else if (choice === 'keep') {
        await signOut();
      } else if (choice === 'sync') {
        const summary = await session.syncNow();
        if (summary.outcome === 'held') {
          showError(new AppError('network'));
        } else if (summary.outcome === 'error') {
          showError(new AppError('local_storage'));
        } else {
          // Llegó todo, o quedó algo que no sale (rechazado, sesión caducada de nuevo): se vuelve a mirar y, si queda algo, a preguntar.
          await decide(account, true);
        }
      }
    },
    [ask, showError, signOut],
  );

  const run = useCallback(async (): Promise<void> => {
    if (running.current) {
      return;
    }
    running.current = true;
    setBusy(true);
    try {
      if (userId === undefined) {
        await signOut();
      } else {
        await attempt(userId, false);
      }
    } finally {
      running.current = false;
      setBusy(false);
    }
  }, [attempt, signOut, userId]);

  return { run, pending: pending || busy };
}
