import { useMutation, useQueryClient } from '@tanstack/react-query';

import { AppError } from '@/core/errors';
import { useSessionUser } from '@/features/auth';

import { clientCheckinRepository } from '../data/client-checkin-repository';
import type { Answer } from '../domain/answers';
import type { PendingCheckin } from '../domain/pending-checkin';
import { clearCheckinDraft } from './checkin-draft';
import { pendingCheckinKey } from './use-checkins';

export type SubmitCheckinVariables = {
  readonly checkin: PendingCheckin;
  readonly answers: readonly Answer[];
};

/**
 * Enviar el check-in (T7.9, ADR 0066; por la outbox, ADR 0002): GUARDA el envío en la cola del dispositivo con la hora del toque. Sin
 * red espera en el dispositivo y sale al volver la conexión. Devuelve `submit`, que resuelve cuando está GUARDADO (la pantalla vuelve
 * a la pestaña) y lanza el `AppError` del fallo (`local_storage`: la pantalla enseña el aviso con el texto de su código y
 * «Reintentar»), e `isPending`. Se usa `mutateAsync` y no los callbacks de `mutate` porque estos no corren si la pantalla se
 * desmonta antes de que acabe la escritura.
 *
 * El servidor aún no tiene el envío: al guardarlo, el check-in pasa a «ninguno pendiente» en la caché (de donde lee la pestaña) y el
 * borrador se borra (si en la caché hay otro check-in más reciente, ese se queda). Antes se cancela una lectura en curso: traería el check-in como pendiente y lo pisaría. NO se relee al terminar:
 * mientras la cola tenga algo sin enviar, lo guardado manda (`usePendingCheckin`), y cuando se vacía `SyncHost` lo relee todo. Si
 * el guardado falla, no se toca nada: el formulario y el borrador siguen como estaban. Sin sesión lanza `auth`.
 */
export function useSubmitCheckin() {
  const userId = useSessionUser()?.id;
  const queryClient = useQueryClient();
  const mutation = useMutation<void, unknown, SubmitCheckinVariables>({
    // Guardar en la cola es LOCAL: no necesita red y no debe quedar en pausa cuando no la hay.
    networkMode: 'always',
    mutationFn: async ({ checkin, answers }) => {
      if (userId === undefined) {
        throw new AppError('auth');
      }
      await clientCheckinRepository.submit({
        clientId: userId,
        checkinId: checkin.id,
        answers,
        submittedAt: new Date().toISOString(),
      });
    },
    onMutate: async () => {
      if (userId !== undefined) {
        await queryClient.cancelQueries({ queryKey: pendingCheckinKey(userId) });
      }
    },
    onSuccess: (_data, { checkin }) => {
      if (userId !== undefined) {
        const key = pendingCheckinKey(userId);
        // Solo si el pendiente de la caché es el que se acaba de enviar: si mientras tanto el servidor creó otro más reciente (el formulario
        // se queda con el que abrió), ese sigue pendiente.
        if (queryClient.getQueryData<PendingCheckin | null>(key)?.id === checkin.id) {
          queryClient.setQueryData<PendingCheckin | null>(key, null);
        }
        clearCheckinDraft(queryClient, userId);
      }
    },
  });
  return { submit: mutation.mutateAsync, isPending: mutation.isPending };
}
