/**
 * Sesión de entreno del cliente (T5.4, ADR 0052). TypeScript puro. Lo que el cliente ha registrado de UN entreno (`workout_logs`)
 * y de sus series (`workout_set_logs`), y las cuentas pequeñas que necesita la pantalla para pintarlas.
 */

/** Los estados de un entreno en la base (`workout_status`). La app crea `in_progress` (T5.4) y lo pasa a `completed` (T5.5). */
export const SESSION_STATUSES = ['in_progress', 'completed', 'skipped'] as const;
export type SessionStatus = (typeof SESSION_STATUSES)[number];

/** Una serie registrada: lo que se hizo de verdad (no lo que tocaba). */
export type SetLog = {
  readonly id: string;
  /** El id de la fila de la rutina (`routine_exercises.id`), el mismo que lleva `WorkoutExercise.id`. */
  readonly routineExerciseId: string;
  /** Desde 1: el lugar de la serie dentro del ejercicio. */
  readonly setIndex: number;
  readonly reps: number;
  /** `null` = sin carga (peso corporal). */
  readonly weightKg: number | null;
  readonly rpe: number | null;
};

/** Un entreno con sus series. */
export type WorkoutSession = {
  readonly id: string;
  /** El día de la rutina (`plan_days.id`), el mismo que lleva `WorkoutDay.id`. */
  readonly planDayId: string;
  /** El día del dispositivo en que se empezó (`YYYY-MM-DD`). */
  readonly localDate: string;
  readonly status: SessionStatus;
  /** Cuándo empezó (ISO 8601); `null` solo en un entreno omitido, que la app no crea. */
  readonly startedAt: string | null;
  /** Cuándo terminó (ISO 8601); `null` mientras sigue en curso. */
  readonly finishedAt: string | null;
  readonly sets: readonly SetLog[];
};

/** La serie más alta que admite la base (`workout_set_logs_set_index_range`: de 1 a 50). */
export const MAX_SET_INDEX = 50;

const bySetIndex = (a: SetLog, b: SetLog) => a.setIndex - b.setIndex;

/** Las series registradas de un ejercicio, por número de serie. */
export function setsOfExercise(
  sets: readonly SetLog[],
  routineExerciseId: string,
): readonly SetLog[] {
  return sets.filter((set) => set.routineExerciseId === routineExerciseId).sort(bySetIndex);
}

/** La serie registrada de un ejercicio con ese número, si la hay. */
export function setAt(
  sets: readonly SetLog[],
  routineExerciseId: string,
  setIndex: number,
): SetLog | undefined {
  return sets.find(
    (set) => set.routineExerciseId === routineExerciseId && set.setIndex === setIndex,
  );
}

/**
 * Las series con `set` guardada: sustituye la que tenía su mismo `id` o, si la caché venía vieja, la que ocupaba su mismo lugar
 * (mismo ejercicio y número); si no hay ninguna, la añade. Así una serie nunca sale dos veces.
 */
export function withSet(sets: readonly SetLog[], set: SetLog): readonly SetLog[] {
  const rest = sets.filter(
    (item) =>
      item.id !== set.id &&
      !(item.routineExerciseId === set.routineExerciseId && item.setIndex === set.setIndex),
  );
  return [...rest, set];
}

/** Las series sin la de ese `id`. */
export function withoutSet(sets: readonly SetLog[], id: string): readonly SetLog[] {
  return sets.filter((set) => set.id !== id);
}

/**
 * Cuántas filas de serie se enseñan de un ejercicio: las que tocan (`planned`) más las que la persona ha añadido (`extra`), y
 * nunca menos que la serie más alta ya registrada (si hizo una serie 5 de un ejercicio de 4, la fila no desaparece). Tope de la base.
 */
export function rowCount(planned: number, extra: number, sets: readonly SetLog[]): number {
  const highest = sets.reduce((max, set) => Math.max(max, set.setIndex), 0);
  return Math.min(MAX_SET_INDEX, Math.max(planned + extra, highest));
}

/**
 * El ejercicio (su lugar en la lista, desde 0) por el que se abre un entreno (ADR 0110): el primero al que le faltan series de las que
 * tocaban o, si no le faltan a ninguno, el último.
 */
export function startExercise(
  exercises: readonly { readonly id: string; readonly sets: number }[],
  sets: readonly SetLog[],
): number {
  const pending = exercises.findIndex(
    (exercise) => setsOfExercise(sets, exercise.id).length < exercise.sets,
  );
  return pending === -1 ? Math.max(0, exercises.length - 1) : pending;
}
