import {
  addDays,
  adherenceLevel,
  computeAdherence,
  hasFixedWeekdays,
  periodDates,
  periodEndingOn,
  scheduledDayOn,
  type AdherenceLevel,
  type AdherenceResult,
  type Diet,
  type MealRecord,
  type Period,
  type Routine,
} from '@/features/adherence';
import { isoWeekday } from '@/core/utils/local-date';

/**
 * Vista semanal del plan del cliente (T5.9, ADR 0056). TypeScript puro. Toda la cuenta sale del dominio de adherencia
 * (`computeAdherence`, `scheduledDayOn`): esta vista solo reparte sus resultados en los siete días de la semana y no repite
 * ninguna regla, así que lo que enseña cada día y la adherencia de arriba no pueden contradecirse.
 *
 * - La SEMANA es la de calendario (lunes a domingo) que contiene «hoy».
 * - La ADHERENCIA es la de los últimos siete días que acaban AYER, no hoy: lo que hoy aún no ha llegado a su hora (la cena de
 *   las nueve) restaría puntos a quien va bien. El día de hoy se ve en la fila de su día, con lo que lleva hecho.
 */

/** Cuántos días mira la adherencia que enseña la pantalla. */
export const ADHERENCE_DAYS = 7;
export const DAYS_PER_WEEK = 7;

/**
 * La dieta vigente como la necesita la vista: lo que hace falta para saber qué día toca (`startsOn`, `publishedOn`, `weekdays`),
 * el nombre del día y los ids de sus comidas. Es un subconjunto del plan que lee «Hoy» (`TodayPlan`), que ya la cumple; así este
 * dominio no importa de otra feature.
 */
export type WeekDietPlan = {
  readonly startsOn: string | null;
  readonly publishedOn: string;
  readonly days: readonly {
    readonly name: string | null;
    readonly weekdays: readonly number[];
    readonly meals: readonly { readonly id: string }[];
  }[];
};

/** La rutina vigente: solo importa cuándo toca cada día (es un subconjunto de `WorkoutPlan`). */
export type WeekRoutinePlan = Routine;

export type WeekPeriods = {
  /** Lunes a domingo de la semana de hoy. */
  readonly week: Period;
  /** Los días de la adherencia: siete, hasta ayer. */
  readonly adherence: Period;
  /** Todo lo que hay que leer de los registros: desde el primer día de la adherencia hasta hoy. */
  readonly records: Period;
};

/** Los periodos de `today` (`YYYY-MM-DD`), o `null` si no es un día que exista. */
export function weekPeriods(today: string): WeekPeriods | null {
  const weekday = isoWeekday(today);
  const monday = weekday === null ? null : addDays(today, 1 - weekday);
  const sunday = monday === null ? null : addDays(monday, DAYS_PER_WEEK - 1);
  const yesterday = addDays(today, -1);
  const adherence = yesterday === null ? null : periodEndingOn(yesterday, ADHERENCE_DAYS);
  if (monday === null || sunday === null || adherence === null) {
    return null;
  }
  return {
    week: { from: monday, to: sunday },
    adherence,
    records: { from: adherence.from, to: today },
  };
}

export type WeekInput = {
  /** El día del dispositivo (`YYYY-MM-DD`). */
  readonly today: string;
  readonly diet: WeekDietPlan | null;
  readonly routine: WeekRoutinePlan | null;
  /** Las marcas de comida de `records` (las de fuera del periodo no cuentan). */
  readonly meals: readonly MealRecord[];
  /** Los días (`YYYY-MM-DD`) de los entrenos terminados de `records`: uno por entreno, un día puede salir dos veces. */
  readonly workoutDays: readonly string[];
};

/** Las comidas de un día: nada que tocara o las que tocaban y cuántas lleva hechas. */
export type WeekDayMeals =
  | { readonly kind: 'none' }
  | {
      readonly kind: 'day';
      /** El nombre que le puso el profesional; sin él, la pantalla dice «Día N». */
      readonly name: string | null;
      /** El lugar del día en la dieta (empieza en 1). */
      readonly number: number;
      readonly planned: number;
      readonly done: number;
    };

export type WeekDayWorkout = {
  /** Tocaba entrenar ese día: solo en una rutina con días de la semana fijados (si no, es una cuota semanal). */
  readonly planned: boolean;
  /** Hay un entreno terminado ese día, tocara o no. */
  readonly done: boolean;
};

export type WeekDayView = {
  readonly date: string;
  /** 1 = lunes … 7 = domingo. */
  readonly weekday: number;
  readonly when: 'past' | 'today' | 'future';
  readonly meals: WeekDayMeals;
  readonly workout: WeekDayWorkout;
};

export type WeekQuota = {
  readonly planned: number;
  readonly done: number;
};

export type WeekAdherence = {
  readonly period: Period;
  readonly result: AdherenceResult;
  readonly level: AdherenceLevel;
};

export type WeekView = {
  readonly adherence: WeekAdherence;
  /** Siete días, de lunes a domingo. */
  readonly days: readonly WeekDayView[];
  /**
   * Los entrenos de ESTA semana si la rutina no fija días de la semana (cuota semanal, ADR 0056): los planificados cuentan los
   * días de la semana que valen para la rutina (si se publicó el jueves, solo los de jueves a domingo). `null` si no hay rutina
   * o si sus días están fijados (entonces cada día dice si tocaba).
   */
  readonly quota: WeekQuota | null;
};

function toAdherenceDiet(diet: WeekDietPlan): Diet {
  return {
    startsOn: diet.startsOn,
    publishedOn: diet.publishedOn,
    days: diet.days.map((day) => ({
      weekdays: day.weekdays,
      mealIds: day.meals.map((meal) => meal.id),
    })),
  };
}

function whenIs(date: string, today: string): WeekDayView['when'] {
  if (date === today) {
    return 'today';
  }
  return date < today ? 'past' : 'future';
}

/**
 * La semana de `input.today` y la adherencia de los siete días hasta ayer, o `null` si `today` no es un día que exista. Cada día
 * pregunta al dominio de adherencia por sí solo (un periodo de un día), de modo que la fila y el porcentaje usan la misma cuenta.
 */
export function buildWeek(input: WeekInput): WeekView | null {
  const periods = weekPeriods(input.today);
  if (periods === null) {
    return null;
  }
  const diet = input.diet === null ? null : toAdherenceDiet(input.diet);
  const workouts = input.workoutDays.map((localDate) => ({
    localDate,
    status: 'completed' as const,
  }));
  const trained = new Set(input.workoutDays);
  // Una rutina es de días fijos o de cuota semanal (ADR 0056): cada una se cuenta de una manera y la otra queda en `null`.
  const fixedRoutine =
    input.routine !== null && hasFixedWeekdays(input.routine) ? input.routine : null;
  const quotaRoutine =
    input.routine !== null && !hasFixedWeekdays(input.routine) ? input.routine : null;

  const days = periodDates(periods.week).map((date, index): WeekDayView => {
    const scheduled = diet === null ? null : scheduledDayOn(diet, date);
    let meals: WeekDayMeals = { kind: 'none' };
    if (scheduled?.kind === 'day') {
      const tally = computeAdherence({
        period: { from: date, to: date },
        diet,
        routine: null,
        meals: input.meals,
        workouts: [],
      }).meals;
      meals = {
        kind: 'day',
        name: input.diet?.days[scheduled.index]?.name ?? null,
        number: scheduled.index + 1,
        planned: tally.planned,
        done: tally.done,
      };
    }
    return {
      date,
      weekday: index + 1,
      when: whenIs(date, input.today),
      meals,
      workout: {
        planned: fixedRoutine !== null && scheduledDayOn(fixedRoutine, date).kind === 'day',
        done: trained.has(date),
      },
    };
  });

  const quotaTally =
    quotaRoutine === null
      ? null
      : computeAdherence({
          period: periods.week,
          diet: null,
          routine: quotaRoutine,
          meals: [],
          workouts,
        }).workouts;
  // Sin entrenos que cumplir esta semana (rutina de un día publicada el sábado: `round(2 / 7)` es 0) no hay cuota que enseñar.
  const quota = quotaTally !== null && quotaTally.planned > 0 ? quotaTally : null;

  const result = computeAdherence({
    period: periods.adherence,
    diet,
    routine: input.routine,
    meals: input.meals,
    workouts,
  });
  return {
    adherence: { period: periods.adherence, result, level: adherenceLevel(result.percent) },
    days,
    quota,
  };
}
