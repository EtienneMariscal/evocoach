import type { WeekDayView, WeekQuota, WeekView } from './week';

/** Cómo se pinta un día en el resumen de «Hoy»: entrenó, descansa (solo si la rutina fija sus días) o el número del día. */
export type DayMark = 'trained' | 'rest' | 'number';

export type SummaryDay = WeekDayView & { readonly mark: DayMark };

export type WeekSummary = {
  readonly days: readonly SummaryDay[];
  /** Entrenos hechos de los de esta semana, o `null` si esta semana no toca ninguno. */
  readonly workouts: WeekQuota | null;
  /** Hay comidas planificadas algún día de la semana. */
  readonly hasMeals: boolean;
};

/** La semana de «Plan» resumida en una fila de siete días (ADR 0105). Solo reparte lo que ya calculó `buildWeek`: no cuenta nada de otra manera. */
export function summarizeWeek(week: WeekView): WeekSummary {
  const fixed = week.days.filter((day) => day.workout.planned);
  return {
    days: week.days.map((day) => ({
      ...day,
      mark: day.workout.done
        ? 'trained'
        : fixed.length > 0 && !day.workout.planned
          ? 'rest'
          : 'number',
    })),
    workouts:
      week.quota ??
      (fixed.length > 0
        ? { planned: fixed.length, done: fixed.filter((day) => day.workout.done).length }
        : null),
    hasMeals: week.days.some((day) => day.meals.kind === 'day' && day.meals.planned > 0),
  };
}
