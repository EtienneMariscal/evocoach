import type { UseQueryResult } from '@tanstack/react-query';
import { useEffect } from 'react';

import { useToast } from '@/features/feedback';

/**
 * Una relectura que falla con los datos ya en pantalla: los datos se quedan y sale un aviso con «Reintentar» (ADR 0023). Sin datos
 * no hace nada: de eso se ocupa `QueryStatus`.
 */
export function useRefreshFailureToast(
  query: Pick<UseQueryResult, 'isError' | 'error' | 'data' | 'refetch'>,
) {
  const { showError } = useToast();
  const { refetch } = query;
  const refreshError = query.isError && query.data !== undefined ? query.error : null;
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
