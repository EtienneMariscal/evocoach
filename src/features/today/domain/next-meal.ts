import { isMealDone, type MealCompletion } from './meal-completions';
import type { TodayDay, TodayMeal } from './today-plan';

/** Cuántos alimentos se nombran antes de decir «y N más». */
const NAMED_FOODS = 3;

/**
 * La próxima comida (ADR 0107): la primera con alimentos que va DESPUÉS de la última marcada como hecha. No se sabe a qué hora es cada una,
 * así que manda el orden de la dieta. Una que quedó atrás sin marcar no vuelve a salir: no se la ha comido y la pantalla no lo reprocha.
 * `null` si ya no queda ninguna.
 */
export function nextMeal(day: TodayDay, completions: readonly MealCompletion[]): TodayMeal | null {
  let next: TodayMeal | null = null;
  for (const meal of day.meals) {
    if (isMealDone(completions, meal.id)) {
      next = null;
    } else if (next === null && meal.items.length > 0) {
      next = meal;
    }
  }
  return next;
}

/** Los primeros alimentos de la comida, por su nombre, y cuántos más lleva. */
export function namedFoods(meal: TodayMeal): { readonly names: string; readonly more: number } {
  const names = meal.items.map((item) => item.foodName);
  return {
    names: names.slice(0, NAMED_FOODS).join(', '),
    more: Math.max(0, names.length - NAMED_FOODS),
  };
}
