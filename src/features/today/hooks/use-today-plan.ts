import { skipToken, useQuery, useQueryClient } from '@tanstack/react-query';
import { useFocusEffect } from 'expo-router';
import { useCallback } from 'react';

import { userQueryKeys } from '@/core/query';
import { useSessionUser } from '@/features/auth';

import { todayRepository } from '../data/today-repository';

const todayKeys = userQueryKeys('today');

/** La dieta vigente del cliente (T5.1). Cuelga de la familia de la cuenta: cambiar de cuenta no enseña lo de la anterior. */
export const todayPlanKey = (userId: string) => todayKeys.scoped(userId, 'active-diet');

/** La dieta vigente del cliente con sus días, comidas y alimentos, o `null` si su profesional aún no le ha publicado ninguna. */
export function useTodayPlan() {
  const userId = useSessionUser()?.id;
  return useQuery({
    queryKey: todayPlanKey(userId ?? ''),
    queryFn: userId === undefined ? skipToken : () => todayRepository.activeDiet(userId),
  });
}

/**
 * Vuelve a leer la dieta cada vez que la pestaña «Hoy» recupera el foco (T5.1): las pestañas siguen montadas al cambiar de una a
 * otra, y sin esto el cliente no vería lo que su profesional publicó hasta reiniciar la app. No reinicia una lectura que ya está
 * en curso (la del primer montaje). Hasta T6.8 (la invalidación por versión del plan) es lo único que la mantiene al día.
 */
export function useRefreshTodayOnFocus() {
  const userId = useSessionUser()?.id;
  const queryClient = useQueryClient();
  useFocusEffect(
    useCallback(() => {
      if (userId !== undefined) {
        void queryClient.invalidateQueries(
          { queryKey: todayPlanKey(userId) },
          { cancelRefetch: false },
        );
      }
    }, [userId, queryClient]),
  );
}
