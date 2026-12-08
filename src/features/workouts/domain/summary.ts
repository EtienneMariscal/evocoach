/**
 * Resumen de un entreno terminado (T5.5, ADR 0054). TypeScript puro: las cuentas que enseña la pantalla de resumen sobre lo
 * registrado de verdad (las series), no sobre lo que tocaba.
 */

import { durationSeconds } from './finish';
import { setsOfExercise, type SetLog } from './session';

const CENTS = 100;

/** Kilos → centésimas enteras: el volumen se suma en enteros (`22,5 × 8 + 22,4 × 8` no da `359,20000000000005`). */
const toCents = (kg: number) => Math.round(kg * CENTS);

/** Lo que el resumen necesita saber de un ejercicio de la rutina: su id (el de `SetLog.routineExerciseId`) y su nombre. */
export type SummaryExercise = { readonly id: string; readonly name: string };

export type ExerciseSummary = {
  readonly exerciseId: string;
  readonly name: string;
  /** Las series que se registraron de ese ejercicio, por número de serie (nunca vacío). */
  readonly sets: readonly SetLog[];
};

export type WorkoutSummary = {
  /** `null` si no se sabe cuándo empezó o terminó. */
  readonly durationSeconds: number | null;
  /** Los ejercicios con alguna serie, en el orden de la rutina. */
  readonly exercises: readonly ExerciseSummary[];
  /** Cuántos ejercicios tenía el día de la rutina. */
  readonly plannedExercises: number;
  readonly setCount: number;
  readonly repsTotal: number;
  /** Carga × repeticiones de las series con carga, en kilos; `null` si ninguna serie llevó carga (todo con el peso corporal). */
  readonly volumeKg: number | null;
};

/**
 * El resumen de un entreno: lo que duró, qué ejercicios se hicieron y cuántas series, repeticiones y kilos movieron. Solo cuenta
 * las series de los ejercicios que están en `exercises` (los del día de la rutina): una serie de un ejercicio que el profesional
 * ya quitó no se suma a un total que no se podría ver desglosado.
 */
export function summarizeWorkout(
  session: { readonly startedAt: string | null; readonly finishedAt: string | null },
  sets: readonly SetLog[],
  exercises: readonly SummaryExercise[],
): WorkoutSummary {
  const done: ExerciseSummary[] = [];
  for (const exercise of exercises) {
    const mine = setsOfExercise(sets, exercise.id);
    if (mine.length > 0) {
      done.push({ exerciseId: exercise.id, name: exercise.name, sets: mine });
    }
  }
  const counted = done.flatMap((exercise) => exercise.sets);
  const loaded = counted.filter((set) => set.weightKg !== null);
  return {
    durationSeconds: durationSeconds(session.startedAt, session.finishedAt),
    exercises: done,
    plannedExercises: exercises.length,
    setCount: counted.length,
    repsTotal: counted.reduce((sum, set) => sum + set.reps, 0),
    volumeKg:
      loaded.length === 0
        ? null
        : loaded.reduce((sum, set) => sum + toCents(set.weightKg ?? 0) * set.reps, 0) / CENTS,
  };
}
