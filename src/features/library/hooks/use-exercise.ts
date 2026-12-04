import { skipToken, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { AppError } from '@/core/errors';
import { useSessionUser } from '@/features/auth';

import { exercisesRepository } from '../data/exercises-repository';
import type { ExerciseInput } from '../domain/exercise-form';
import { exerciseKey, exercisesKey } from './library-keys';

/** Un ejercicio por su id (`null` si no existe o no se ve), para editarlo. */
export function useExercise(id: string) {
  const userId = useSessionUser()?.id;
  return useQuery({
    queryKey: exerciseKey(userId ?? '', id),
    queryFn: userId === undefined ? skipToken : () => exercisesRepository.get(id),
  });
}

/**
 * Crea un ejercicio propio (sin `id`) o guarda los cambios de uno (con `id`). Al terminar, también si falla, se invalida todo lo de
 * ejercicios de la cuenta (las búsquedas se guardan 5 minutos). No se devuelve la promesa de la invalidación: la pantalla no tiene
 * que esperar a que se refresque la lista para volver atrás. Los fallos los muestra quien llama (`mutate(…, { onError })`).
 */
export function useSaveExercise(id?: string) {
  const userId = useSessionUser()?.id;
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: ExerciseInput) => {
      if (userId === undefined) {
        return Promise.reject(new AppError('auth'));
      }
      return id === undefined
        ? exercisesRepository.create(userId, input)
        : exercisesRepository.update(id, input);
    },
    onSettled: () => {
      if (userId !== undefined) {
        void queryClient.invalidateQueries({ queryKey: exercisesKey(userId) });
      }
    },
  });
}
