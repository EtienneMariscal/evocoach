import { skipToken, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { userQueryKeys } from '@/core/query';
import { useSessionUser } from '@/features/auth';

import { invitationsRepository } from '../data/invitations-repository';

const invitationsKeys = userQueryKeys('invitations');

/** La clave de la lista de invitaciones de una cuenta (por cuenta: no se mezcla con la de otra, ADR 0023). */
export const invitationsListKey = (userId: string) => invitationsKeys.scoped(userId, 'list');

/** Las invitaciones del profesional con sesión, las más recientes primero. */
export function useInvitations() {
  const userId = useSessionUser()?.id;
  return useQuery({
    queryKey: invitationsListKey(userId ?? ''),
    queryFn: userId === undefined ? skipToken : () => invitationsRepository.list(),
  });
}

/**
 * Tras crear o revocar, y también si falla (puede que otro dispositivo la haya canjeado o revocado), se vuelve a leer la lista.
 * Devolver la promesa mantiene la mutación «en curso» hasta que la lista está al día: el botón sigue ocupado hasta entonces.
 */
function useRefreshInvitations() {
  const userId = useSessionUser()?.id;
  const queryClient = useQueryClient();
  return () =>
    userId === undefined
      ? Promise.resolve()
      : queryClient.invalidateQueries({ queryKey: invitationsKeys.user(userId) });
}

/** Crea una invitación nueva. Los fallos los muestra quien llama (`mutate(…, { onError })`): son códigos de `AppError`. */
export function useCreateInvitation() {
  const refresh = useRefreshInvitations();
  return useMutation({
    mutationFn: () => invitationsRepository.create(),
    onSettled: refresh,
  });
}

/** Revoca una invitación pendiente por su id. */
export function useRevokeInvitation() {
  const refresh = useRefreshInvitations();
  return useMutation({
    mutationFn: (id: string) => invitationsRepository.revoke(id),
    onSettled: refresh,
  });
}
