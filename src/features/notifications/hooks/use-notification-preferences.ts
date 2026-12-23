import { skipToken, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { AppError } from '@/core/errors';
import { userQueryKeys } from '@/core/query';
import { useSessionUser } from '@/features/auth';

import { notificationPreferencesRepository } from '../data/notification-preferences-repository';
import {
  preferenceKinds,
  toPreferences,
  toRows,
  type NotificationPreferences,
  type NotificationRole,
} from '../domain/notification-preferences';

const keys = userQueryKeys('notifications');

/** Sin el rol: una cuenta tiene uno y no cambia (se fija una vez en el alta). */
const preferencesKey = (userId: string) => keys.scoped(userId, 'preferences');

/** Las preferencias de aviso guardadas de la cuenta con sesión (T8.9, ADR 0078). */
export function useNotificationPreferences(role: NotificationRole) {
  const userId = useSessionUser()?.id;
  return useQuery({
    queryKey: preferencesKey(userId ?? ''),
    queryFn:
      userId === undefined
        ? skipToken
        : async () =>
            toPreferences(
              await notificationPreferencesRepository.read(userId, preferenceKinds(role)),
              role,
            ),
  });
}

/**
 * Guarda las preferencias. `save` lanza el `AppError`, y no un callback de `mutate`: el aviso sale aunque la pantalla se cierre mientras
 * guarda. Al terminar deja en la caché lo que devolvió la base.
 */
export function useSaveNotificationPreferences(role: NotificationRole) {
  const userId = useSessionUser()?.id;
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: async (preferences: NotificationPreferences) => {
      if (userId === undefined) {
        throw new AppError('auth');
      }
      const saved = await notificationPreferencesRepository.save(userId, toRows(preferences, role));
      return { userId, preferences: toPreferences(saved, role) };
    },
    onSuccess: (saved) => {
      queryClient.setQueryData(preferencesKey(saved.userId), saved.preferences);
    },
  });
  return { save: mutation.mutateAsync, isPending: mutation.isPending };
}
