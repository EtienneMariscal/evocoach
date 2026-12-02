import type { UseQueryResult } from '@tanstack/react-query';

/**
 * `true` si la consulta no tiene datos y espera a que vuelva la red (`fetchStatus: 'paused'`: su primer intento ya falló sin
 * conexión y el reintento está en pausa). Sin esto la pantalla vería `status: 'pending'` y se quedaría cargando sin fin; con
 * esto puede enseñar el error de red con «Reintentar», y la consulta sigue sola cuando vuelve la conexión (ADR 0023).
 */
export function isWaitingForNetwork(query: Pick<UseQueryResult, 'data' | 'fetchStatus'>): boolean {
  return query.data === undefined && query.fetchStatus === 'paused';
}
