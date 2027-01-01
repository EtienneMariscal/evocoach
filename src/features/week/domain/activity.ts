import { addDays, periodDates, type MealRecord, type Period } from '@/features/adherence';
import { isoWeekday } from '@/core/utils/local-date';

/**
 * Lo que un cliente ha registrado día a día en las últimas semanas (ADR 0108). TypeScript puro. NO es la adherencia: no compara con lo que tocaba, que en
 * tres meses pudo cambiar varias veces de plan. Solo dice qué días entrenó o marcó alguna comida.
 */

/** Cuántas semanas de calendario se enseñan, contando la de hoy. */
export const ACTIVITY_WEEKS = 12;
const DAYS_PER_WEEK = 7;

/** `trained`: terminó un entreno; `meals`: solo marcó comidas; `none`: nada; `future`: aún no ha llegado. */
export type ActivityMark = 'trained' | 'meals' | 'none' | 'future';

export type ActivityDay = {
  readonly date: string;
  readonly mark: ActivityMark;
  readonly isToday: boolean;
};

export type Activity = {
  /** Siete filas, de lunes a domingo, cada una con ese día de cada semana, de la más antigua a la de hoy. */
  readonly rows: readonly (readonly ActivityDay[])[];
  /** Días con algún entreno terminado. */
  readonly trainedDays: number;
  /** Días con alguna comida marcada como hecha, entrenara o no. */
  readonly mealDays: number;
};

/** Desde el lunes de hace once semanas hasta hoy, o `null` si `today` no es un día que exista. */
export function activityPeriod(today: string): Period | null {
  const weekday = isoWeekday(today);
  const from =
    weekday === null ? null : addDays(today, 1 - weekday - (ACTIVITY_WEEKS - 1) * DAYS_PER_WEEK);
  return from === null ? null : { from, to: today };
}

type ActivityInput = {
  readonly today: string;
  readonly meals: readonly MealRecord[];
  /** El día de cada entreno terminado (uno puede salir dos veces). */
  readonly workoutDays: readonly string[];
};

/** Reparte lo registrado en la cuadrícula de doce semanas. Lo que cae fuera del periodo no cuenta. */
export function buildActivity({ today, meals, workoutDays }: ActivityInput): Activity {
  const period = activityPeriod(today);
  const lastDay = period === null ? null : addDays(period.from, ACTIVITY_WEEKS * DAYS_PER_WEEK - 1);
  if (period === null || lastDay === null) {
    return { rows: [], trainedDays: 0, mealDays: 0 };
  }
  const trained = new Set(workoutDays);
  const eaten = new Set(
    meals.filter((meal) => meal.status === 'done').map((meal) => meal.localDate),
  );
  const markOf = (date: string): ActivityMark => {
    if (date > today) {
      return 'future';
    }
    return trained.has(date) ? 'trained' : eaten.has(date) ? 'meals' : 'none';
  };
  const dates = periodDates({ from: period.from, to: lastDay });
  const past = dates.filter((date) => date <= today);
  return {
    rows: Array.from({ length: DAYS_PER_WEEK }, (_unused, weekday) =>
      dates
        .filter((_date, index) => index % DAYS_PER_WEEK === weekday)
        .map((date) => ({ date, mark: markOf(date), isToday: date === today })),
    ),
    trainedDays: past.filter((date) => trained.has(date)).length,
    mealDays: past.filter((date) => eaten.has(date)).length,
  };
}
