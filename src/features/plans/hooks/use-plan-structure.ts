import { skipToken, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { AppError } from '@/core/errors';
import { useSessionUser } from '@/features/auth';

import { structureRepository } from '../data/structure-repository';
import type { DietTargets } from '../domain/diet-targets';
import type { ItemInput } from '../domain/item-form';
import type { RoutineDetails, RoutineExerciseInput } from '../domain/routine-form';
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

/** Añade un ejercicio con sus series y repeticiones al final de un día de rutina (T4.12). */
export function useAddExercise(planId: string) {
  return useStructureMutation<RoutineExerciseInput & { dayId: string }>(
    planId,
    ({ dayId, ...input }) => structureRepository.addExercise(dayId, input),
  );
}

/** Cambia series, repeticiones, descanso, RPE y nota de un ejercicio de rutina (T4.12). */
export function useUpdateExercise(planId: string) {
  return useStructureMutation<RoutineDetails & { exerciseRowId: string }>(
    planId,
    ({ exerciseRowId, ...details }) => structureRepository.updateExercise(exerciseRowId, details),
  );
}

/** Quita un ejercicio de un día de rutina (T4.12). */
export function useRemoveExercise(planId: string) {
  return useStructureMutation<{ exerciseRowId: string }>(planId, ({ exerciseRowId }) =>
    structureRepository.removeExercise(exerciseRowId),
  );
}

/** Pone los días del plan en el orden de la lista (los ids de TODOS, en el orden nuevo; T4.11). */
export function useReorderDays(planId: string) {
  return useStructureMutation<{ dayIds: readonly string[] }>(planId, ({ dayIds }) =>
    structureRepository.reorderDays(planId, dayIds),
  );
}

/** Pone las comidas de un día en el orden de la lista (los ids de TODAS, en el orden nuevo; T4.11). */
export function useReorderMeals(planId: string) {
  return useStructureMutation<{ dayId: string; mealIds: readonly string[] }>(
    planId,
    ({ dayId, mealIds }) => structureRepository.reorderMeals(dayId, mealIds),
  );
}

/** Pone los ejercicios de un día de rutina en el orden de la lista (los ids de TODOS, en el orden nuevo; T4.13). */
export function useReorderExercises(planId: string) {
  return useStructureMutation<{ dayId: string; exerciseIds: readonly string[] }>(
    planId,
    ({ dayId, exerciseIds }) => structureRepository.reorderExercises(dayId, exerciseIds),
  );
}

/** Duplica un ejercicio de rutina con sus detalles, justo después del original (T4.13). */
export function useDuplicateExercise(planId: string) {
  return useStructureMutation<{ exerciseRowId: string }>(planId, ({ exerciseRowId }) =>
    structureRepository.duplicateExercise(exerciseRowId),
  );
}

/** Duplica un día con sus comidas y alimentos, justo después del original (T4.11). */
export function useDuplicateDay(planId: string) {
  return useStructureMutation<{ dayId: string }>(planId, ({ dayId }) =>
    structureRepository.duplicateDay(dayId),
  );
}

/** Duplica una comida con sus alimentos, justo después de la original (T4.11). */
export function useDuplicateMeal(planId: string) {
  return useStructureMutation<{ mealId: string }>(planId, ({ mealId }) =>
    structureRepository.duplicateMeal(mealId),
  );
}

/** Borra un día con todo lo que tiene dentro (T4.11). */
export function useDeleteDay(planId: string) {
  return useStructureMutation<{ dayId: string }>(planId, ({ dayId }) =>
    structureRepository.deleteDay(dayId),
  );
}

/** Borra una comida con sus alimentos (T4.11). */
export function useDeleteMeal(planId: string) {
  return useStructureMutation<{ mealId: string }>(planId, ({ mealId }) =>
    structureRepository.deleteMeal(mealId),
  );
}

/** Cambia el nombre de un día; `null` lo deja sin nombre (T4.11). */
export function useUpdateDay(planId: string) {
  return useStructureMutation<DayInput & { dayId: string }>(planId, ({ dayId, ...input }) =>
    structureRepository.updateDay(dayId, input),
  );
}

/** Cambia el tipo y el nombre de una comida (T4.11). */
export function useUpdateMeal(planId: string) {
  return useStructureMutation<MealInput & { mealId: string }>(planId, ({ mealId, ...input }) =>
    structureRepository.updateMeal(mealId, input),
  );
}
