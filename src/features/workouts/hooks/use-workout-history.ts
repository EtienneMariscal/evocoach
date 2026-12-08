import { skipToken, useQuery, useQueryClient } from '@tanstack/react-query';
import { useFocusEffect } from 'expo-router';
import { useCallback } from 'react';

import { useSessionUser } from '@/features/auth';

import { workoutSessionsRepository } from '../data/workout-sessions-repository';
import { allCompletedDaysKey, completedDaysKey, workoutHistoryKey } from './workout-keys';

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
 * Los días (`YYYY-MM-DD`) de los entrenos terminados entre `from` y `to`, ambos incluidos (T5.9, ADR 0056): uno por entreno, así
 * que un día con dos entrenos sale dos veces. Sin sesión no hay consulta. Terminar un entreno lo invalida (`useFinishSession`).
 */
export function useCompletedWorkoutDays(from: string, to: string) {
  const userId = useSessionUser()?.id;
  return useQuery({
    queryKey: completedDaysKey(userId ?? '', from, to),
    queryFn:
      userId === undefined
        ? skipToken
        : () => workoutSessionsRepository.completedDays(userId, from, to),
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

/**
 * Vuelve a leer los días entrenados cada vez que la pestaña «Plan» recupera el foco (T5.9): sigue montada al cambiar de pestaña y
 * un entreno terminado en otro móvil (o desde «Hoy») no cambiaría la adherencia hasta cerrar la app. Invalida todos los periodos de
 * la cuenta; solo se vuelven a leer los que están en pantalla. No cancela una lectura en curso.
 */
export function useRefreshCompletedDaysOnFocus() {
  const userId = useSessionUser()?.id;
  const queryClient = useQueryClient();
  useFocusEffect(
    useCallback(() => {
      if (userId !== undefined) {
        void queryClient.invalidateQueries(
          { queryKey: allCompletedDaysKey(userId) },
          { cancelRefetch: false },
        );
      }
    }, [userId, queryClient]),
  );
}
