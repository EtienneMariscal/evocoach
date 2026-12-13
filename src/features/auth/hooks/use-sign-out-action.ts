import { useCallback } from 'react';

import { logger } from '@/core/logging';
import { useToast } from '@/features/feedback';

import { useSignOut } from './use-auth-actions';

/** Lo que se puede pedir al cerrar la sesión. */
export type SignOutOptions = {
  /**
   * Lo que se hace cuando la sesión YA está cerrada (también tras un «Reintentar» del aviso de fallo): por ejemplo, borrar del
   * dispositivo lo que la persona decidió descartar (T6.10). Si la sesión no se cierra, no se ejecuta. Un fallo suyo se registra y no
   * se enseña: la sesión ya está cerrada y no hay nada que la persona pueda repetir.
   */
  readonly afterSignOut?: (() => Promise<void> | void) | undefined;
};

/**
 * Cierra la sesión y, si falla (sin red, por ejemplo), lo AVISA en vez de quedarse callado: aviso con el texto del error y, si
 * repetir puede salir bien, «Reintentar». Si sale bien no hace nada más: `AppNavigator` ya cierra las zonas de quien tenía
 * sesión y `useClearQueriesOnAccountChange` vacía la caché de esa cuenta. Lo usan los ajustes de cada zona y la pantalla de
 * fallo de acceso.
 */
export function useSignOutAction() {
  const { run: signOut, pending } = useSignOut();
  const { showError } = useToast();

  const run = useCallback(
    async function attempt(options: SignOutOptions = {}): Promise<void> {
      const result = await signOut();
      if (!result.ok) {
        showError(result.error, {
          onRetry: () => {
            void attempt(options);
          },
        });
        return;
      }
      try {
        await options.afterSignOut?.();
      } catch (error) {
        logger.warn('auth.after_sign_out_failed', error);
      }
    },
    [signOut, showError],
  );

  return { run, pending };
}
