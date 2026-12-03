import { skipToken, useQuery } from '@tanstack/react-query';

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
