import type { Weekday } from '@/core/utils/local-date';

import type { DietTargets } from './diet-targets';
import type { PlanSummary } from './plan';

/** Los tipos de comida de la base de datos (enum `meal_type`). El orden es el del día. */
export const MEAL_TYPES = [
  'breakfast',
  'mid_morning',
  'lunch',
  'snack',
  'dinner',
  'other',
] as const;
export type MealType = (typeof MEAL_TYPES)[number];

/** Lo mismo que `diet_meals_label_valid` y `plan_days_name_valid` (migración 005): 1–80 caracteres. */
export const DAY_NAME_MAX_LENGTH = 80;
export const MEAL_LABEL_MAX_LENGTH = 80;

/**
 * Un alimento de una comida (T4.9): la COPIA que guarda la base de datos (nombre y macros de esa cantidad, que calcula el trigger
 * `snapshot_diet_item`). Tiene los mismos campos que `Macros`, así que una lista de ítems vale directamente para `mealTotals`.
 */
export type DietItem = {
  readonly id: string;
  readonly position: number;
  /** `null` = el alimento se borró del catálogo: el ítem conserva su copia pero ya no admite cambiar la cantidad. */
  readonly foodId: string | null;
  readonly foodName: string;
  readonly quantityG: number;
  readonly kcal: number;
  readonly proteinG: number;
  readonly carbsG: number;
  readonly fatG: number;
  /** `null` = el alimento no tiene el dato (no es un cero). */
  readonly fiberG: number | null;
  /** La marca de la fila (`updated_at`, tal cual la devuelve la base: no se convierte en fecha, perdería microsegundos). */
  readonly updatedAt: string;
};

export type DietMeal = {
  readonly id: string;
  readonly position: number;
  readonly updatedAt: string;
  readonly mealType: MealType;
  readonly label: string | null;
  readonly items: readonly DietItem[];
};

/** Los límites de `routine_exercises` (migración 005): las comprobaciones `*_range` y `notes_length`. */
export const SETS_MIN = 1;
export const SETS_MAX = 20;
export const REPS_MIN = 1;
export const REPS_MAX = 100;
export const REST_MAX_SECONDS = 3600;
export const RPE_MIN = 1;
export const RPE_MAX = 10;
/** El RPE objetivo es `numeric(3, 1)`: un decimal como mucho. */
export const RPE_DECIMALS = 1;
export const EXERCISE_NOTES_MAX_LENGTH = 500;

/**
 * Un ejercicio de un día de rutina (T4.12): lo que se hace (series y repeticiones, de `repsMin` a `repsMax`), el descanso y el RPE
 * objetivo, más una nota. El nombre es la COPIA que guardó el trigger `snapshot_routine_exercise` al elegir el ejercicio.
 */
export type RoutineExercise = {
  readonly id: string;
  readonly position: number;
  /** `null` = el ejercicio se borró del catálogo: queda su nombre, pero las series y repeticiones siguen siendo editables. */
  readonly exerciseId: string | null;
  readonly exerciseName: string;
  readonly sets: number;
  readonly repsMin: number;
  readonly repsMax: number;
  /** `null` = sin descanso indicado (no es un cero). */
  readonly restSeconds: number | null;
  /** `null` = sin RPE objetivo. */
  readonly targetRpe: number | null;
  readonly notes: string | null;
  /** La marca de la fila (`updated_at`): lo que la edición devuelve para no pisar un cambio ajeno (T4.14, ADR 0041). */
  readonly updatedAt: string;
};

/**
 * Un día del plan. En una dieta lo que cuelga son las comidas (`meals`) y en una rutina, los ejercicios (`exercises`): la base de
 * datos solo deja colgar de cada plan lo de su tipo (triggers de la migración 005), así que la otra lista sale vacía.
 */
export type PlanDay = {
  readonly id: string;
  readonly position: number;
  /** Sin nombre = «Día N», que pone la pantalla. */
  readonly name: string | null;
  /** Los días de la semana en que toca (ADR 0089), de lunes a domingo. Vacío = no se han elegido. */
  readonly weekdays: readonly Weekday[];
  readonly updatedAt: string;
  readonly meals: readonly DietMeal[];
  readonly exercises: readonly RoutineExercise[];
};

/** Un plan con sus objetivos diarios (T4.10; `NO_TARGETS` si no tiene), sus días, las comidas de cada día y los alimentos de cada comida. */
export type PlanStructure = {
  readonly plan: PlanSummary;
  readonly targets: DietTargets;
  readonly days: readonly PlanDay[];
};

const byPosition = (a: { readonly position: number }, b: { readonly position: number }) =>
  a.position - b.position;

/**
 * Los días, las comidas de cada día, los alimentos de cada comida y los ejercicios de cada día por su `position` (la base no
 * garantiza el orden de lo que embebe).
 */
export function sortDays(days: readonly PlanDay[]): readonly PlanDay[] {
  return [...days].sort(byPosition).map((day) => ({
    ...day,
    meals: [...day.meals]
      .sort(byPosition)
      .map((meal) => ({ ...meal, items: [...meal.items].sort(byPosition) })),
    exercises: [...day.exercises].sort(byPosition),
  }));
}

/** La posición siguiente a las que hay: una más que la mayor, o 0 si no hay ninguna. */
export function nextPosition(positions: readonly number[]): number {
  return positions.length === 0 ? 0 : Math.max(...positions) + 1;
}

export type MoveDirection = 'up' | 'down';

/**
 * El orden nuevo de una lista de ids al mover uno una posición (T4.11): intercambia con el vecino de arriba o de abajo. `null` si
 * no hay a dónde moverlo (ya es el primero o el último) o si el id no está en la lista. Devuelve una lista nueva. Es lo que se
 * manda a `reorder_plan_days` y `reorder_diet_meals`, que reciben la lista COMPLETA en el orden pedido.
 */
export function moveId(
  ids: readonly string[],
  id: string,
  direction: MoveDirection,
): readonly string[] | null {
  const from = ids.indexOf(id);
  const to = direction === 'up' ? from - 1 : from + 1;
  if (from === -1 || to < 0 || to >= ids.length) {
    return null;
  }
  const moved = [...ids];
  moved[from] = ids[to] as string;
  moved[to] = id;
  return moved;
}

/** Un plan archivado es histórico: la RLS no deja escribirlo, y la pantalla tampoco lo ofrece. */
export function isPlanEditable(plan: PlanSummary): boolean {
  return plan.status !== 'archived';
}
