import { skipToken, useQuery, useQueryClient } from '@tanstack/react-query';

import { userQueryKeys } from '@/core/query';
import { useSessionUser } from '@/features/auth';

import { clientsRepository } from '../data/clients-repository';

const clientsKeys = userQueryKeys('clients');

/** La clave de la lista de clientes de un profesional (por cuenta: no se mezcla con la de otra, ADR 0023). */
export const clientsListKey = (userId: string) => clientsKeys.scoped(userId, 'list');

/** Los clientes con vínculo activo del profesional con sesión. */
export function useClients() {
  const userId = useSessionUser()?.id;
  return useQuery({
    queryKey: clientsListKey(userId ?? ''),
    queryFn: userId === undefined ? skipToken : () => clientsRepository.list(),
  });
}

/**
 * Vuelve a leer lo de los clientes (la lista y lo que cuelgue de la cuenta). Devolver la promesa deja quien la espera «en
 * curso» hasta que la lista está al día: tras desvincular, la fila no vuelve a verse activa por un instante.
 */
export function useRefreshClients() {
  const userId = useSessionUser()?.id;
  const queryClient = useQueryClient();
  return () =>
    userId === undefined
      ? Promise.resolve()
      : queryClient.invalidateQueries({ queryKey: clientsKeys.user(userId) });
}
