import type { UseQueryResult } from '@tanstack/react-query';

/**
 * Una búsqueda que enseña la lista del texto ANTERIOR mientras llega la suya (`placeholderData`), salvo que no vaya a llegar: sin red queda
 * en pausa y esa lista se quedaría puesta con «Buscando…» sin fin. Entonces es una consulta sin datos, y la pantalla dice «sin red».
 */
export function searchResult<Data>(query: UseQueryResult<Data>): UseQueryResult<Data> {
  // Los tres se leen siempre: `useQuery` solo avisa de los cambios de lo que se lee al pintar.
  const { data, isPlaceholderData, fetchStatus } = query;
  if (data === undefined || !isPlaceholderData || fetchStatus !== 'paused') {
    return query;
  }
  return { ...query, data: undefined } as unknown as UseQueryResult<Data>;
}
