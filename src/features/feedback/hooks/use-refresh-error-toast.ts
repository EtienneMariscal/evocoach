import type { UseQueryResult } from '@tanstack/react-query';
import { useEffect } from 'react';

import { useToast } from './use-toast';

/**
 * Avisa de una relectura que falla cuando la pantalla YA tiene datos (aunque viejos): la lista se queda como está y el aviso (solo
 * el texto del código del error, con «Reintentar» si puede salir bien al repetir) lo dice. Con una consulta sin datos no hace
 * nada: ese fallo lo enseña la propia pantalla en su sitio (`QueryStatus`). Un solo aviso a la vez: lo reemplaza el siguiente.
 */
export function useRefreshErrorToast(query: UseQueryResult): void {
  const { showError } = useToast();
  const { refetch } = query;
  // `data` se lee SIEMPRE (no solo con `isError`): `useQuery` solo avisa de los cambios de lo que se lee al pintar, y sin esto la
  // pantalla que use este hook sin mirar `data` no se enteraría de que ya los hay.
  const hasData = query.data !== undefined;
  const refreshError = query.isError && hasData ? query.error : null;
  useEffect(() => {
    if (refreshError !== null) {
      showError(refreshError, {
        onRetry: () => {
          void refetch();
        },
      });
    }
  }, [refreshError, showError, refetch]);
}
