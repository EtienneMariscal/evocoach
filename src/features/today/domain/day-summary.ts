import { dayTotals } from '@/features/plans';

import { isMealDone, type MealCompletion } from './meal-completions';
import type { TodayDay } from './today-plan';

/** Lo que lleva y lo que suma el día, en unidades enteras: es lo que se enseña, y así lo que queda siempre cuadra a la vista. */
export type Amount = { readonly done: number; readonly planned: number };

export type DaySummary = {
  readonly kcal: Amount;
  readonly proteinG: Amount;
  readonly carbsG: Amount;
  readonly fatG: Amount;
  readonly meals: Amount;
};

/**
 * Lo que lleva hoy (ADR 0105): suma las comidas MARCADAS como hechas y la compara con lo que suman todas las del día, no con el objetivo
 * diario del plan. Un plan puede quedarse un poco por debajo de su objetivo, y entonces el anillo pediría comer algo que no está en
 * la dieta. `null` si el día no suma kcal (sin comidas o sin alimentos): no hay nada que medir.
 */
export function daySummary(
  day: TodayDay,
  completions: readonly MealCompletion[],
): DaySummary | null {
  const doneMeals = day.meals.filter((meal) => isMealDone(completions, meal.id));
  const planned = dayTotals(day);
  const done = dayTotals({ meals: doneMeals });
  if (Math.round(planned.kcal) === 0) {
    return null;
  }
  const amount = (key: 'kcal' | 'proteinG' | 'carbsG' | 'fatG'): Amount => ({
    done: Math.round(done[key]),
    planned: Math.round(planned[key]),
  });
  return {
    kcal: amount('kcal'),
    proteinG: amount('proteinG'),
    carbsG: amount('carbsG'),
    fatG: amount('fatG'),
    meals: { done: doneMeals.length, planned: day.meals.length },
  };
}

/** La parte hecha, de 0 a 1. Sin nada planificado, 0. */
export const ratioOf = ({ done, planned }: Amount): number =>
  planned === 0 ? 0 : Math.min(1, done / planned);
