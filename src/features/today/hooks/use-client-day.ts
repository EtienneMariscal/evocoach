import { skipToken, useQuery, useQueryClient } from '@tanstack/react-query';
import { useFocusEffect } from 'expo-router';
import { useCallback } from 'react';

import { useSessionUser } from '@/features/auth';

import { mealCompletionsRepository } from '../data/meal-completions-repository';
import { todayRepository } from '../data/today-repository';
import type { MealMark } from '../domain/meal-completions';
import { clientDayKey, clientDietKey, clientMealMarksKey } from './today-keys';

/** La dieta vigente de un cliente, leída por su profesional (ADR 0108). La RLS solo deja leerla con vínculo activo. */
export function useClientDiet(clientId: string) {
  const proId = useSessionUser()?.id;
  return useQuery({
    queryKey: clientDietKey(proId ?? '', clientId),
    queryFn: proId === undefined ? skipToken : () => todayRepository.activeDiet(clientId),
  });
}

/** Las marcas de comidas de un cliente de los días `from` a `to`, leídas por su profesional (ADR 0108). */
export function useClientMealMarks(clientId: string, from: string, to: string) {
  const proId = useSessionUser()?.id;
  return useQuery<readonly MealMark[]>({
    queryKey: clientMealMarksKey(proId ?? '', clientId, from, to),
    queryFn:
      proId === undefined
        ? skipToken
        : () => mealCompletionsRepository.forPeriod(clientId, from, to),
  });
}

/** Vuelve a leer la dieta y las marcas del cliente al recuperar el foco la ficha: él registra desde su móvil. */
export function useRefreshClientDayOnFocus(clientId: string) {
  const proId = useSessionUser()?.id;
  const queryClient = useQueryClient();
  useFocusEffect(
    useCallback(() => {
      if (proId !== undefined) {
        void queryClient.invalidateQueries(
          { queryKey: clientDayKey(proId, clientId) },
          { cancelRefetch: false },
        );
      }
    }, [proId, clientId, queryClient]),
  );
}
