import { skipToken, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { AppError } from '@/core/errors';
import { useSessionUser } from '@/features/auth';

import { foodsRepository } from '../data/foods-repository';
import type { FoodInput } from '../domain/food-form';
import { foodKey, foodsKey } from './library-keys';

/** Un alimento por su id (`null` si no existe o no se ve), para editarlo. */
export function useFood(id: string) {
  const userId = useSessionUser()?.id;
  return useQuery({
    queryKey: foodKey(userId ?? '', id),
    queryFn: userId === undefined ? skipToken : () => foodsRepository.get(id),
  });
}

/**
 * Crea un alimento propio (sin `id`) o guarda los cambios de uno (con `id`). Al terminar, también si falla, se invalida todo lo de
 * alimentos de la cuenta (T4.2 guardó las búsquedas 5 minutos): la lista enseña el alimento nuevo o el editado, y una lectura
 * fresca deshace lo que otro dispositivo haya cambiado. Los fallos los muestra quien llama (`mutate(…, { onError })`).
 */
export function useSaveFood(id?: string) {
  const userId = useSessionUser()?.id;
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: FoodInput) => {
      if (userId === undefined) {
        return Promise.reject(new AppError('auth'));
      }
      return id === undefined
        ? foodsRepository.create(userId, input)
        : foodsRepository.update(id, input);
    },
    // Sin devolver la promesa: TanStack espera a `onSettled` antes de dar la mutación por hecha, y la pantalla no tiene que
    // aguardar a que se refresque la lista para volver atrás.
    onSettled: () => {
      if (userId !== undefined) {
        void queryClient.invalidateQueries({ queryKey: foodsKey(userId) });
      }
    },
  });
}
