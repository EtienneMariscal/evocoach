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
};

export type DietMeal = {
  readonly id: string;
  readonly position: number;
  readonly mealType: MealType;
  readonly label: string | null;
  readonly items: readonly DietItem[];
};

export type PlanDay = {
  readonly id: string;
  readonly position: number;
  /** Sin nombre = «Día N», que pone la pantalla. */
  readonly name: string | null;
  readonly meals: readonly DietMeal[];
};

/** Un plan con sus objetivos diarios (T4.10; `NO_TARGETS` si no tiene), sus días, las comidas de cada día y los alimentos de cada comida. */
export type PlanStructure = {
  readonly plan: PlanSummary;
  readonly targets: DietTargets;
  readonly days: readonly PlanDay[];
};

const byPosition = (a: { readonly position: number }, b: { readonly position: number }) =>
  a.position - b.position;

/** Los días, las comidas de cada día y los alimentos de cada comida por su `position` (la base no garantiza el orden de lo que embebe). */
export function sortDays(days: readonly PlanDay[]): readonly PlanDay[] {
  return [...days].sort(byPosition).map((day) => ({
    ...day,
    meals: [...day.meals]
      .sort(byPosition)
      .map((meal) => ({ ...meal, items: [...meal.items].sort(byPosition) })),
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
