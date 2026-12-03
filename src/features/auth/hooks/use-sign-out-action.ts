import { useCallback } from 'react';

import { useToast } from '@/features/feedback';

import { useSignOut } from './use-auth-actions';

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
    async function attempt(): Promise<void> {
      const result = await signOut();
      if (!result.ok) {
        showError(result.error, {
          onRetry: () => {
            void attempt();
          },
        });
      }
    },
    [signOut, showError],
  );

  return { run, pending };
}
