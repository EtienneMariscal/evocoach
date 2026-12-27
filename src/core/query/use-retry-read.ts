import {
  useQueryClient,
  type Query,
  type QueryClient,
  type UseQueryResult,
} from '@tanstack/react-query';
import { useCallback } from 'react';

/** Su último intento no llegó: falló, o está en pausa hasta que vuelva la red. Una que se está leyendo no cuenta. */
function didNotArrive({ state }: Query): boolean {
  return (
    state.fetchStatus === 'paused' || (state.status === 'error' && state.fetchStatus === 'idle')
  );
}

/**
 * Vuelve a pedir las lecturas a la vista (con alguna pantalla mirándolas) que no llegaron.
 *
 * Una en pausa por la red se CORTA antes de pedirla otra vez: TanStack Query, si la consulta no tiene datos, responde a `refetch` con la
 * misma promesa parada, así que «Reintentar» no hacía nada mientras el sistema dijera que no hay red, aunque se equivocara.
 */
function retryFailedReads(client: QueryClient): void {
  const failed = client.getQueryCache().findAll({ type: 'active', predicate: didNotArrive });
  for (const query of failed) {
    void query.cancel({ revert: true });
  }
  void client.refetchQueries({ type: 'active', predicate: (query) => failed.includes(query) });
}

/** «Reintentar» de una lectura: recibe el `refetch` de la que la persona quiere repetir y termina con ella (en pausa, no termina). */
export type RetryRead = (refetch: UseQueryResult['refetch']) => Promise<void>;

/**
 * Lo que hace CUALQUIER «Reintentar» de una lectura (ADR 0095), en vez de llamar a `refetch` a secas: lo intenta de verdad también sin red
 * (la pantalla pasa a «cargando» y, si sigue sin haberla, vuelve a decirlo) y repite a la vez las demás lecturas a la vista que fallaron:
 * con la red o el servidor caídos fallan varias, y pulsar en una basta para todas. La función es siempre la misma.
 */
export function useRetryRead(): RetryRead {
  const client = useQueryClient();
  return useCallback(
    async (refetch) => {
      retryFailedReads(client);
      // Sin cortar la que se acaba de lanzar: solo la pide si no constaba como fallida.
      await refetch({ cancelRefetch: false });
    },
    [client],
  );
}
