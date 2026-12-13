import { useEffect, useRef } from 'react';

import { logger } from '@/core/logging';
import { sweepOrphanedLocalData } from '@/core/offline/runtime';
import { useSessionStatus, useSessionUser } from '@/features/auth';

/**
 * Al arrancar la app, una sola vez y en cuanto se sabe si hay sesión, barre lo que quedó en el dispositivo de cuentas que ya no la
 * tienen (T6.10, ADR 0002): las cachés de consultas, siempre, y las colas de escrituras solo si están vacías (una cola con registros
 * sin enviar es de la persona y se conserva hasta que vuelva a entrar). Es lo que cierra el hueco de «el proceso murió antes de
 * borrar la caché de la cuenta que se iba». No toca nada de la cuenta con sesión, que se pregunta de nuevo antes de cada fichero
 * (alguien puede iniciar sesión mientras se barre) y no bloquea nada: un fallo se registra y se reintenta en el próximo arranque.
 */
export function useSweepOrphanedLocalData(): void {
  const status = useSessionStatus();
  const userId = useSessionUser()?.id ?? null;
  const current = useRef(userId);
  const swept = useRef(false);

  useEffect(() => {
    current.current = userId;
  }, [userId]);

  useEffect(() => {
    if (swept.current || (status !== 'signed-in' && status !== 'signed-out')) {
      return;
    }
    swept.current = true;
    sweepOrphanedLocalData(() => current.current).catch((error: unknown) => {
      logger.warn('local_data.sweep_failed', error);
    });
  }, [status]);
}
