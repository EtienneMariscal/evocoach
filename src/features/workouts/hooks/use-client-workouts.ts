import { skipToken, useQuery, useQueryClient } from '@tanstack/react-query';
import { useFocusEffect } from 'expo-router';
import { useCallback } from 'react';

import { useSessionUser } from '@/features/auth';

import { routineRepository } from '../data/routine-repository';
import { workoutSessionsRepository } from '../data/workout-sessions-repository';
import {
  clientRoutineKey,
  clientWorkoutDaysKey,
  clientWorkoutHistoryKey,
  clientWorkoutsKey,
} from './workout-keys';

/**
 * El historial de entrenos terminados de un CLIENTE, leído por su profesional (T5.10, ADR 0057), del más reciente al más antiguo.
 * Es la misma consulta que la del cliente (`history`) con el id del cliente (la RLS solo deja leer `workout_logs` al profesional con
 * vínculo activo), pero con la clave del profesional. Sin sesión no hay consulta.
 */
export function useClientWorkoutHistory(clientId: string) {
  const proId = useSessionUser()?.id;
  return useQuery({
    queryKey: clientWorkoutHistoryKey(proId ?? '', clientId),
    queryFn: proId === undefined ? skipToken : () => workoutSessionsRepository.history(clientId),
  });
}

/** La rutina vigente de un cliente, leída por su profesional (ADR 0108). */
export function useClientRoutine(clientId: string) {
  const proId = useSessionUser()?.id;
  return useQuery({
    queryKey: clientRoutineKey(proId ?? '', clientId),
    queryFn: proId === undefined ? skipToken : () => routineRepository.activeRoutine(clientId),
  });
}

/** El día de cada entreno terminado de un cliente entre `from` y `to`, leídos por su profesional (ADR 0108). */
export function useClientWorkoutDays(clientId: string, from: string, to: string) {
  const proId = useSessionUser()?.id;
  return useQuery({
    queryKey: clientWorkoutDaysKey(proId ?? '', clientId, from, to),
    queryFn:
      proId === undefined
        ? skipToken
        : () => workoutSessionsRepository.completedDays(clientId, from, to),
  });
}

/**
 * Vuelve a leer los entrenos del cliente cada vez que su ficha recupera el foco: el cliente entrena desde su móvil y lo que el
 * profesional ve no cambiaría hasta cerrar la app. `cancelRefetch: false` no cancela una lectura en curso (la del primer montaje).
 */
export function useRefreshClientWorkoutsOnFocus(clientId: string) {
  const proId = useSessionUser()?.id;
  const queryClient = useQueryClient();
  useFocusEffect(
    useCallback(() => {
      if (proId !== undefined) {
        void queryClient.invalidateQueries(
          { queryKey: clientWorkoutsKey(proId, clientId) },
          { cancelRefetch: false },
        );
      }
    }, [proId, clientId, queryClient]),
  );
}
