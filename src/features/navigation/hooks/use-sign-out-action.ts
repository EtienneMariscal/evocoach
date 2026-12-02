import { useCallback } from 'react';

import { useSignOut } from '@/features/auth';
import { useToast } from '@/features/feedback';

/**
 * Cierra la sesión y, si falla (sin red, por ejemplo), lo AVISA en vez de quedarse callado: aviso con el texto del error y, si
 * repetir puede salir bien, «Reintentar». Si sale bien no hace nada más: `AppNavigator` ya cierra las zonas de quien tenía
 * sesión. Lo usan los ajustes provisionales de cada zona y la pantalla de fallo de acceso (T2.12 los sustituye).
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
