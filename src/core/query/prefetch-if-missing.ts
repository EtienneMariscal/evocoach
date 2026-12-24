import type { QueryClient, QueryKey } from '@tanstack/react-query';

/**
 * Lee una consulta que la caché no tiene, para poder abrirla después sin red. Si ya hay algo guardado no pide nada: ponerlo al día es cosa
 * de su pantalla. Sin reintentos: uno por falta de red se quedaría en pausa hasta que volviera, con quien espera colgado.
 */
export async function prefetchIfMissing<Data>(
  queryClient: QueryClient,
  queryKey: QueryKey,
  read: () => Promise<Data>,
): Promise<void> {
  if (queryClient.getQueryData(queryKey) === undefined) {
    await queryClient.fetchQuery({ queryKey, queryFn: read, staleTime: 0, retry: false });
  }
}
