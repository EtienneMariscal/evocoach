import type { UseQueryResult } from '@tanstack/react-query';
import { useCallback, useEffect, useRef } from 'react';

import { AppError } from '@/core/errors';
import { useRetryRead } from '@/core/query';

import { useToast } from './use-toast';

/**
 * El `onRefresh` de una lista («tirar para refrescar»). Vuelve a leer y, si no hay red, lo DICE: la relectura se queda en pausa hasta que
 * vuelva, que no es un error de la consulta, y sin esto la rueda se paraba y la lista vieja parecía recién leída. Una relectura en segundo
 * plano sin red sigue callada (nadie la pidió). Los demás fallos los avisa `useRefreshErrorToast` y, sin datos, la propia pantalla.
 */
export function usePullToRefresh(
  query: Pick<UseQueryResult, 'data' | 'fetchStatus' | 'refetch'>,
): () => void {
  const { showError } = useToast();
  const retry = useRetryRead();
  const { refetch, fetchStatus } = query;
  const hasData = query.data !== undefined;
  /** El gesto que aún no se sabe cómo ha acabado (uno nuevo sustituye al anterior), o `null`. */
  const asked = useRef<object | null>(null);

  const refresh = useCallback(() => {
    const pull = {};
    asked.current = pull;
    void retry(refetch).then(() => {
      if (asked.current === pull) {
        asked.current = null;
      }
    });
  }, [retry, refetch]);

  useEffect(() => {
    if (fetchStatus !== 'paused' || asked.current === null) {
      return;
    }
    asked.current = null;
    if (hasData) {
      showError(new AppError('network'), { onRetry: refresh });
    }
  }, [fetchStatus, hasData, showError, refresh]);

  return refresh;
}
