import { periodDates, type Period } from './period';
import { isActiveOn, scheduledDayOn, type ScheduleDay, type SchedulePlan } from './schedule';

/**
 * Adherencia (T5.11, ADR 0051). TypeScript puro. DEFINICIÓN PROVISIONAL [S] del plan (§13, T5.11):
 *
 *   adherencia = (comidas hechas + entrenos hechos) / (comidas planificadas + entrenos planificados), en el periodo,
 *   sobre la estructura del plan VIGENTE.
 *
 *   - Una comida está planificada un día si la dieta vigente tiene ese día de plan (`scheduledDayOn`) y la comida es de él. Está
 *     hecha si ese día tiene un registro `done` de ESA comida. `skipped` (el cliente dice que no la hizo) cuenta como planificada y
 *     no hecha. Un registro de una comida que ese día no tocaba (el plan cambió) no cuenta ni suma.
 *   - Un entreno está planificado un día si la rutina vigente tiene ese día de plan: UNO por día, sea cual sea el número de
 *     ejercicios. Está hecho si ese día hay algún registro `completed`; `in_progress` y `skipped` no. Entrenar un día que no tocaba
 *     no suma (ni sobra: no hace subir la adherencia por encima de lo planificado).
 *   - Una rutina en la que NINGÚN día fija sus días de la semana tiene una CUOTA SEMANAL (ADR 0056, que sustituye lo que decía la
 *     0051): tantos entrenos por semana como días tiene («una rutina de tres días se entrena tres veces por semana», ADR 0049).
 *     En un periodo de `n` días que cuentan (desde la publicación y el inicio) se planifican `round(cuota × n / 7)` entrenos (siete
 *     días son exactamente la cuota) y están hechos tantos como DÍAS distintos con un entreno completado, sin pasar de lo
 *     planificado. Rotar las sesiones por día de la semana contaría un entreno cada día y se descartó.
 *   - Los días anteriores a la publicación del plan no cuentan (el cliente aún no lo tenía). Los días del periodo son los que
 *     pida quien llama: incluir «hoy» penaliza lo que aún no ha llegado a su hora, así que decidirlo es cosa de la pantalla.
 *   - Sin nada planificado no hay adherencia (`null`), que no es lo mismo que 0 %.
 */

/** Un día de la dieta: cuándo toca y sus comidas (ids). */
export type DietDay = ScheduleDay & {
  readonly mealIds: readonly string[];
};

export type Diet = SchedulePlan<DietDay>;
/** La rutina solo aporta cuándo toca cada día: un entreno por día de plan, y solo si algún día fija días de la semana. */
export type Routine = SchedulePlan<ScheduleDay>;

/** Un registro de comida del cliente (`meal_completions`). */
export type MealRecord = {
  readonly mealId: string;
  readonly localDate: string;
  readonly status: 'done' | 'skipped';
};

/** Un registro de entreno del cliente (`workout_logs`). */
export type WorkoutRecord = {
  readonly localDate: string;
  readonly status: 'completed' | 'in_progress' | 'skipped';
};

export type AdherenceInput = {
  readonly period: Period;
  /** La dieta vigente, o `null` si no tiene. */
  readonly diet: Diet | null;
  /** La rutina vigente, o `null` si no tiene. */
  readonly routine: Routine | null;
  readonly meals: readonly MealRecord[];
  readonly workouts: readonly WorkoutRecord[];
};

export type Tally = {
  readonly planned: number;
  readonly done: number;
};

export type AdherenceResult = {
  readonly meals: Tally;
  readonly workouts: Tally;
  /** Comidas + entrenos planificados. */
  readonly planned: number;
  /** Comidas + entrenos hechos. */
  readonly done: number;
  /** `done / planned`, de 0 a 1; `null` sin nada planificado. */
  readonly ratio: number | null;
  /** El porcentaje entero (0–100, la mitad hacia arriba: 12,5 → 13), para enseñarlo; `null` sin nada planificado. */
  readonly percent: number | null;
};

/** Cada comida hecha, por día: la clave junta día e id con un carácter que no sale de ninguno de los dos. */
const mealKey = (localDate: string, mealId: string) => `${localDate}\u0000${mealId}`;

/**
 * Una rutina solo tiene «día que toca» si algún día fija sus días de la semana. Sin ellos son sesiones que la persona elige
 * (ADR 0049) y no hay un día en que «debiera» entrenar: se planifican por cuota semanal (`weeklyQuotaPlanned`).
 */
export const hasFixedWeekdays = (routine: Routine) =>
  routine.days.some((day) => day.weekdays.length > 0);

const DAYS_PER_WEEK = 7;

/**
 * Cuántos entrenos planifica una rutina SIN días de la semana en `activeDays` días que cuentan: su cuota semanal (los días de la
 * rutina) prorrateada y redondeada. Siete días son exactamente la cuota; el cociente es siempre múltiplo de 1/7, así que nunca cae
 * en un .5 y el redondeo no depende de cómo se redondee (el SQL de T8.1 puede usar `round` de Postgres).
 */
export function weeklyQuotaPlanned(quota: number, activeDays: number): number {
  return Math.round((quota * activeDays) / DAYS_PER_WEEK);
}

export function computeAdherence(input: AdherenceInput): AdherenceResult {
  const doneMeals = new Set(
    input.meals
      .filter((record) => record.status === 'done')
      .map((record) => mealKey(record.localDate, record.mealId)),
  );
  const trainedDays = new Set(
    input.workouts.filter((record) => record.status === 'completed').map((r) => r.localDate),
  );

  let mealsPlanned = 0;
  let mealsDone = 0;
  let workoutsPlanned = 0;
  let workoutsDone = 0;
  // Rutina con cuota semanal: los días del periodo que cuentan y los que tienen un entreno completado.
  let quotaDays = 0;
  let quotaTrainedDays = 0;
  const quota = input.routine !== null && !hasFixedWeekdays(input.routine) ? input.routine : null;

  for (const date of periodDates(input.period)) {
    const dietDay = input.diet === null ? null : scheduledDayOn(input.diet, date);
    if (dietDay?.kind === 'day') {
      for (const mealId of new Set(dietDay.day.mealIds)) {
        mealsPlanned += 1;
        if (doneMeals.has(mealKey(date, mealId))) {
          mealsDone += 1;
        }
      }
    }

    const routineDay =
      input.routine === null || quota !== null ? null : scheduledDayOn(input.routine, date);
    if (routineDay?.kind === 'day') {
      workoutsPlanned += 1;
      if (trainedDays.has(date)) {
        workoutsDone += 1;
      }
    }
    if (quota !== null && isActiveOn(quota, date)) {
      quotaDays += 1;
      if (trainedDays.has(date)) {
        quotaTrainedDays += 1;
      }
    }
  }
  if (quota !== null) {
    workoutsPlanned = weeklyQuotaPlanned(quota.days.length, quotaDays);
    workoutsDone = Math.min(quotaTrainedDays, workoutsPlanned);
  }

  const planned = mealsPlanned + workoutsPlanned;
  const done = mealsDone + workoutsDone;
  return {
    meals: { planned: mealsPlanned, done: mealsDone },
    workouts: { planned: workoutsPlanned, done: workoutsDone },
    planned,
    done,
    ratio: planned === 0 ? null : done / planned,
    percent: planned === 0 ? null : Math.round((done * 100) / planned),
  };
}

/** Cómo se llama un nivel de adherencia (la pantalla le pone icono, texto y tono; nunca solo color). */
export type AdherenceLevel = 'none' | 'high' | 'medium' | 'low';

/** Umbrales PROVISIONALES [S]: de 80 % en adelante es alta; de 50 a 79, media; por debajo, baja. */
export const ADHERENCE_HIGH_PERCENT = 80;
export const ADHERENCE_MEDIUM_PERCENT = 50;

export function adherenceLevel(percent: number | null): AdherenceLevel {
  if (percent === null) {
    return 'none';
  }
  if (percent >= ADHERENCE_HIGH_PERCENT) {
    return 'high';
  }
  return percent >= ADHERENCE_MEDIUM_PERCENT ? 'medium' : 'low';
}
