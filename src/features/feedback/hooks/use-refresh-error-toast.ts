import type { UseQueryResult } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';

import { useRetryRead } from '@/core/query';

import { useToast } from './use-toast';

/**
 * Avisa de una relectura que falla cuando la pantalla YA tiene datos (aunque viejos): lo que se ve se queda como está y el aviso (solo
 * el texto del código del error, con «Reintentar» si puede salir bien al repetir) lo dice. Con una consulta sin datos no hace
 * nada: ese fallo lo enseña la propia pantalla en su sitio (`QueryStatus`). Un solo aviso a la vez: lo reemplaza el siguiente, y su
 * «Reintentar» repite todas las lecturas a la vista que fallaron (`useRetryRead`).
 *
 * `oncePerStreak` es para la consulta que se repite sola cada pocos segundos: un aviso por racha de fallos, no uno por lectura. La
 * racha acaba cuando una lectura sale bien, o cuando la persona pulsa «Reintentar» (si vuelve a fallar, se le dice).
 */
export function useRefreshErrorToast(
  query: Pick<UseQueryResult, 'data' | 'isError' | 'error' | 'refetch'>,
  { oncePerStreak = false }: { readonly oncePerStreak?: boolean } = {},
): void {
  const { showError } = useToast();
  const retry = useRetryRead();
  const { refetch } = query;
  // `data` se lee SIEMPRE (no solo con `isError`): `useQuery` solo avisa de los cambios de lo que se lee al pintar, y sin esto la
  // pantalla que use este hook sin mirar `data` no se enteraría de que ya los hay.
  const hasData = query.data !== undefined;
  const refreshError = query.isError && hasData ? query.error : null;
  const announced = useRef(false);
  useEffect(() => {
    if (refreshError === null) {
      announced.current = false;
      return;
    }
    if (oncePerStreak && announced.current) {
      return;
    }
    announced.current = true;
    showError(refreshError, {
      onRetry: () => {
        announced.current = false;
        void retry(refetch);
      },
    });
  }, [refreshError, oncePerStreak, showError, retry, refetch]);
}
