import { skipToken, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { AppError } from '@/core/errors';
import { useSessionUser } from '@/features/auth';

import { structureRepository } from '../data/structure-repository';
import type { DietTargets } from '../domain/diet-targets';
import type { ItemInput } from '../domain/item-form';
import type { DayInput, MealInput } from '../domain/structure-forms';
import { planDetailKey } from './use-plans';

/** El plan con sus días y comidas, por el `id` de la ruta. */
export function usePlanStructure(planId: string) {
  const userId = useSessionUser()?.id;
  return useQuery({
    queryKey: planDetailKey(userId ?? '', planId),
    queryFn: userId === undefined ? skipToken : () => structureRepository.read(planId),
  });
}

/** Lo común de cada escritura de la estructura: al terminar, también si falla, se vuelve a leer la estructura del plan. */
function useStructureMutation<Input>(planId: string, write: (input: Input) => Promise<void>) {
  const userId = useSessionUser()?.id;
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: Input) =>
      userId === undefined ? Promise.reject(new AppError('auth')) : write(input),
    onSettled: () => {
      if (userId !== undefined) {
        void queryClient.invalidateQueries({ queryKey: planDetailKey(userId, planId) });
      }
    },
  });
}

/** Añade un día al final del plan. */
export function useAddDay(planId: string) {
  return useStructureMutation<DayInput>(planId, (input) =>
    structureRepository.addDay(planId, input),
  );
}

/** Añade una comida al final de un día. */
export function useAddMeal(planId: string) {
  return useStructureMutation<MealInput & { dayId: string }>(planId, ({ dayId, ...input }) =>
    structureRepository.addMeal(dayId, input),
  );
}

/** Añade un alimento con su cantidad al final de una comida (T4.9). */
export function useAddItem(planId: string) {
  return useStructureMutation<ItemInput & { mealId: string }>(planId, ({ mealId, ...input }) =>
    structureRepository.addItem(mealId, input),
  );
}

/** Cambia la cantidad de un alimento de una comida: la base de datos recalcula sus macros (T4.9). */
export function useUpdateItemQuantity(planId: string) {
  return useStructureMutation<{ itemId: string; quantityG: number }>(
    planId,
    ({ itemId, quantityG }) => structureRepository.updateItemQuantity(itemId, quantityG),
  );
}

/** Fija los objetivos diarios de la dieta (T4.10): un campo `null` quita ese objetivo. */
export function useUpdateTargets(planId: string) {
  return useStructureMutation<DietTargets>(planId, (targets) =>
    structureRepository.updateTargets(planId, targets),
  );
}

/** Quita un alimento de una comida (T4.9). */
export function useRemoveItem(planId: string) {
  return useStructureMutation<{ itemId: string }>(planId, ({ itemId }) =>
    structureRepository.removeItem(itemId),
  );
}
