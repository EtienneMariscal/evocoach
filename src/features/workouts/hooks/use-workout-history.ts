import { skipToken, useQuery, useQueryClient } from '@tanstack/react-query';
import { useFocusEffect } from 'expo-router';
import { useCallback } from 'react';

import { useSessionUser } from '@/features/auth';

import { workoutSessionsRepository } from '../data/workout-sessions-repository';
import { workoutHistoryKey } from './workout-keys';

/**
 * El historial de entrenos terminados del cliente (T5.8, ADR 0055), del más reciente al más antiguo. Sin sesión no hay consulta.
 * Es la lista de la sección «Entrenos» de Progreso; terminar un entreno lo invalida (`useFinishSession`).
 */
export function useWorkoutHistory() {
  const userId = useSessionUser()?.id;
  return useQuery({
    queryKey: workoutHistoryKey(userId ?? ''),
    queryFn: userId === undefined ? skipToken : () => workoutSessionsRepository.history(userId),
  });
}

/**
 * Vuelve a leer el historial cada vez que la pantalla recupera el foco (T5.8), por lo mismo que el peso (ADR 0050): las pestañas
 * siguen montadas al cambiar de una a otra y un entreno terminado desde otro dispositivo no aparecería hasta cerrar la app.
 * `cancelRefetch: false` no cancela una lectura ya en curso (la del primer montaje).
 */
export function useRefreshWorkoutHistoryOnFocus() {
  const userId = useSessionUser()?.id;
  const queryClient = useQueryClient();
  useFocusEffect(
    useCallback(() => {
      if (userId !== undefined) {
        void queryClient.invalidateQueries(
          { queryKey: workoutHistoryKey(userId) },
          { cancelRefetch: false },
        );
      }
    }, [userId, queryClient]),
  );
}
