import { useMutation, useQueryClient } from '@tanstack/react-query';

import { AppError } from '@/core/errors';
import { getSessionUser, useSessionUser } from '@/features/auth';
import { useSetDeletesAt } from '@/features/onboarding';

import { accountDeletionRepository } from '../data/account-deletion-repository';

/**
 * Pide o cancela el borrado de la cuenta. Las dos lanzan el `AppError`, y no un callback de `mutate`: el aviso sale aunque la pantalla se cierre.
 * Al confirmarlo el servidor la app cambia de zona sola (`useAppAccess`). Al cancelarlo se vuelve a leer todo: durante la pausa un profesional
 * no podía leer a sus clientes, y lo que hubiera leído entonces saldría vacío.
 *
 * Cada petición lleva la cuenta que la hizo: «Reintentar» o la confirmación pueden pulsarse con otra sesión ya abierta, y el servidor borraría la del
 * momento. Entonces no se manda nada.
 */
export function useAccountDeletion() {
  const userId = useSessionUser()?.id;
  const queryClient = useQueryClient();
  const setDeletesAt = useSetDeletesAt();
  const mutation = useMutation({
    mutationFn: async ({
      owner,
      action,
    }: {
      owner: string | undefined;
      action: 'request' | 'cancel';
    }) => {
      if (owner === undefined || getSessionUser()?.id !== owner) {
        throw new AppError('auth');
      }
      if (action === 'request') {
        return { owner, deletesAt: await accountDeletionRepository.request() };
      }
      await accountDeletionRepository.cancel();
      return { owner, deletesAt: null };
    },
    onSuccess: ({ owner, deletesAt }) => {
      setDeletesAt(owner, deletesAt);
      if (deletesAt === null) {
        void queryClient.invalidateQueries();
      }
    },
  });
  return {
    request: () => mutation.mutateAsync({ owner: userId, action: 'request' }),
    cancel: () => mutation.mutateAsync({ owner: userId, action: 'cancel' }),
    pending: mutation.isPending,
  };
}
