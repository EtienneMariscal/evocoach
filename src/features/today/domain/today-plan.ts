import { daysBetween, isoWeekday } from '@/core/utils/local-date';

/**
 * «Hoy» del cliente (T5.1, ADR 0045). TypeScript puro. Lo que el cliente ve de su dieta VIGENTE (la que su profesional publicó) y la
 * decisión de qué día del plan le toca hoy. Son tipos propios y más pequeños que los del constructor del profesional: el cliente
 * solo lee, y lo que lee es la copia que guardó la base de datos al montar el plan (nombre y macros de cada alimento).
 */

/** Los tipos de comida de la base de datos (enum `meal_type`), en el orden del día. */
export const MEAL_TYPES = [
  'breakfast',
  'mid_morning',
  'lunch',
  'snack',
  'dinner',
  'other',
] as const;
export type MealType = (typeof MEAL_TYPES)[number];

/** Un alimento de una comida: la copia de la base (macros de ESA cantidad). `fiberG` nulo = el alimento no tiene el dato. */
export type TodayItem = {
  readonly id: string;
  readonly position: number;
  readonly foodName: string;
  readonly quantityG: number;
  readonly kcal: number;
  readonly proteinG: number;
  readonly carbsG: number;
  readonly fatG: number;
  readonly fiberG: number | null;
};

export type TodayMeal = {
  readonly id: string;
  readonly position: number;
  readonly mealType: MealType;
  readonly label: string | null;
  readonly items: readonly TodayItem[];
};

export type TodayDay = {
  readonly id: string;
  readonly position: number;
  /** Sin nombre = «Día N», que pone la pantalla. */
  readonly name: string | null;
  /** Los días de la semana en que toca (1 = lunes … 7 = domingo). Vacío = el profesional no los fijó. */
  readonly weekdays: readonly number[];
  readonly meals: readonly TodayMeal[];
};

export type TodayPlan = {
  readonly id: string;
  readonly name: string;
  /** Día en que empieza (`YYYY-MM-DD`), si el profesional lo fijó. */
  readonly startsOn: string | null;
  /** Día (`YYYY-MM-DD`, del dispositivo) en que se publicó: desde ahí se cuenta cuando no hay fecha de inicio. */
  readonly publishedOn: string;
  /** Por `position`: el repositorio los ordena (`sortTodayDays`). */
  readonly days: readonly TodayDay[];
};

/** Qué enseña «Hoy» a partir del plan vigente y del día de hoy. */
export type TodayView =
  /** No tiene dieta vigente. */
  | { readonly kind: 'none' }
  /** Tiene dieta vigente, pero sin ningún día montado. */
  | { readonly kind: 'empty'; readonly plan: TodayPlan }
  /** La dieta aún no ha empezado. */
  | { readonly kind: 'not-started'; readonly plan: TodayPlan; readonly startsOn: string }
  /** Tiene días con día de la semana fijado y hoy no toca ninguno. */
  | { readonly kind: 'rest'; readonly plan: TodayPlan }
  /** Le toca este día: `number` es su lugar en el plan (empieza en 1). */
  | {
      readonly kind: 'day';
      readonly plan: TodayPlan;
      readonly day: TodayDay;
      readonly number: number;
    };

const byPosition = (a: { readonly position: number }, b: { readonly position: number }) =>
  a.position - b.position;

/** Los días, las comidas de cada día y los alimentos de cada comida por su `position` (la base no garantiza el orden de lo que embebe). */
export function sortTodayDays(days: readonly TodayDay[]): readonly TodayDay[] {
  return [...days].sort(byPosition).map((day) => ({
    ...day,
    meals: [...day.meals]
      .sort(byPosition)
      .map((meal) => ({ ...meal, items: [...meal.items].sort(byPosition) })),
  }));
}

/**
 * El día del plan que toca en `today` (`YYYY-MM-DD`, la fecha del dispositivo), con la regla de la ADR 0045:
 *   1. Sin plan vigente: `none`. Con plan sin días: `empty`.
 *   2. Si la dieta empieza después de hoy: `not-started`.
 *   3. Si algún día tiene días de la semana fijados, manda ese criterio: toca el primer día cuyo `weekdays` incluya el día de la
 *      semana de hoy, y si ninguno lo incluye, `rest`. Un día sin `weekdays` no toca nunca en ese caso.
 *   4. Si ninguno los tiene, los días ROTAN: el primero toca el día de inicio (o, sin él, el día en que se publicó), el segundo al
 *      siguiente y así, vuelta a empezar al acabar la lista. Un plan de un solo día es la misma dieta todos los días.
 */
export function todayView(plan: TodayPlan | null, today: string): TodayView {
  if (plan === null) {
    return { kind: 'none' };
  }
  if (plan.days.length === 0) {
    return { kind: 'empty', plan };
  }
  if (plan.startsOn !== null && (daysBetween(today, plan.startsOn) ?? 0) > 0) {
    return { kind: 'not-started', plan, startsOn: plan.startsOn };
  }

  if (plan.days.some((day) => day.weekdays.length > 0)) {
    const weekday = isoWeekday(today);
    const index = plan.days.findIndex((day) => weekday !== null && day.weekdays.includes(weekday));
    const day = plan.days[index];
    return day === undefined
      ? { kind: 'rest', plan }
      : { kind: 'day', plan, day, number: index + 1 };
  }

  const elapsed = Math.max(0, daysBetween(plan.startsOn ?? plan.publishedOn, today) ?? 0);
  const index = elapsed % plan.days.length;
  const day = plan.days[index];
  // `days` no está vacío y `index` es menor que su longitud: `day` existe siempre (lo exige `noUncheckedIndexedAccess`).
  return day === undefined
    ? { kind: 'empty', plan }
    : { kind: 'day', plan, day, number: index + 1 };
}
