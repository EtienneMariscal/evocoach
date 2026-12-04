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

export type DietMeal = {
  readonly id: string;
  readonly position: number;
  readonly mealType: MealType;
  readonly label: string | null;
};

export type PlanDay = {
  readonly id: string;
  readonly position: number;
  /** Sin nombre = «Día N», que pone la pantalla. */
  readonly name: string | null;
  readonly meals: readonly DietMeal[];
};

/** Un plan con sus días y las comidas de cada día (los alimentos de cada comida llegan con T4.9). */
export type PlanStructure = {
  readonly plan: PlanSummary;
  readonly days: readonly PlanDay[];
};

/** Los días y las comidas de cada día por su `position` (la base no garantiza el orden de lo que embebe). */
export function sortDays(days: readonly PlanDay[]): readonly PlanDay[] {
  return [...days]
    .sort((a, b) => a.position - b.position)
    .map((day) => ({ ...day, meals: [...day.meals].sort((a, b) => a.position - b.position) }));
}

/** La posición siguiente a las que hay: una más que la mayor, o 0 si no hay ninguna. */
export function nextPosition(positions: readonly number[]): number {
  return positions.length === 0 ? 0 : Math.max(...positions) + 1;
}

/** Un plan archivado es histórico: la RLS no deja escribirlo, y la pantalla tampoco lo ofrece. */
export function isPlanEditable(plan: PlanSummary): boolean {
  return plan.status !== 'archived';
}
