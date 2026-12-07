import { skipToken, useQuery, useQueryClient } from '@tanstack/react-query';
import { useFocusEffect } from 'expo-router';
import { useCallback } from 'react';

import { userQueryKeys } from '@/core/query';
import { useSessionUser } from '@/features/auth';

import { routineRepository } from '../data/routine-repository';

const workoutKeys = userQueryKeys('workouts');

/** La rutina vigente del cliente (T5.3). Cuelga de la familia de la cuenta: cambiar de cuenta no enseña lo de la anterior. */
export const activeRoutineKey = (userId: string) => workoutKeys.scoped(userId, 'active-routine');

/** La rutina vigente del cliente con sus días y ejercicios, o `null` si su profesional aún no le ha publicado ninguna. */
export function useActiveRoutine() {
  const userId = useSessionUser()?.id;
  return useQuery({
    queryKey: activeRoutineKey(userId ?? ''),
    queryFn: userId === undefined ? skipToken : () => routineRepository.activeRoutine(userId),
  });
}

/**
 * Vuelve a leer la rutina cada vez que la pestaña «Hoy» recupera el foco (T5.3), por lo mismo que la dieta (T5.1): las pestañas
 * siguen montadas al cambiar de una a otra, y sin esto el cliente no vería lo que su profesional publicó hasta reiniciar la app.
 * No reinicia una lectura que ya está en curso. Hasta T6.8 (la invalidación por versión del plan) es lo único que la mantiene al día.
 */
export function useRefreshRoutineOnFocus() {
  const userId = useSessionUser()?.id;
  const queryClient = useQueryClient();
  useFocusEffect(
    useCallback(() => {
      if (userId !== undefined) {
        void queryClient.invalidateQueries(
          { queryKey: activeRoutineKey(userId) },
          { cancelRefetch: false },
        );
      }
    }, [userId, queryClient]),
  );
}
