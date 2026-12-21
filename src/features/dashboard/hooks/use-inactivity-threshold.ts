import { skipToken, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { AppError } from '@/core/errors';
import { useSessionUser } from '@/features/auth';

import { dashboardRepository } from '../data/dashboard-repository';
import { dashboardKey, inactivityThresholdKey } from './dashboard-keys';

/** El umbral de inactividad guardado del profesional con sesión (T8.4, ADR 0072), en días. */
export function useInactivityThreshold() {
  const userId = useSessionUser()?.id;
  return useQuery({
    queryKey: inactivityThresholdKey(userId ?? ''),
    queryFn: userId === undefined ? skipToken : () => dashboardRepository.readThreshold(userId),
  });
}

/**
 * Guarda el umbral. `save` lanza el `AppError` (y no un callback de `mutate`): el aviso de quien lo llama sale aunque la pantalla se
 * haya cerrado mientras guardaba. Al guardar deja el valor nuevo en la caché (el que devolvió la base) y marca el panel como
 * desactualizado: es el servidor quien aplica el umbral al decidir quién está inactivo, así que el panel se vuelve a leer.
 */
export function useSaveInactivityThreshold() {
  const userId = useSessionUser()?.id;
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: (days: number) =>
      userId === undefined
        ? Promise.reject(new AppError('auth'))
        : dashboardRepository.saveThreshold(userId, days),
    onSuccess: (saved) => {
      if (userId !== undefined) {
        queryClient.setQueryData(inactivityThresholdKey(userId), saved);
        void queryClient.invalidateQueries({ queryKey: dashboardKey(userId) });
      }
    },
  });
  return { save: mutation.mutateAsync, isPending: mutation.isPending };
}
