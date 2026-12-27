import { skipToken, useQuery } from '@tanstack/react-query';

import { userQueryKeys } from '@/core/query';
import { useSessionUser } from '@/features/auth';

import { accessRepository } from '../data/access-repository';

const accessKeys = userQueryKeys('access');

/** Quién ha abierto los datos de la persona con sesión (T9.7). */
export function useAccessLog() {
  const userId = useSessionUser()?.id;
  return useQuery({
    queryKey: accessKeys.scoped(userId ?? '', 'log'),
    queryFn: userId === undefined ? skipToken : () => accessRepository.list(),
  });
}
