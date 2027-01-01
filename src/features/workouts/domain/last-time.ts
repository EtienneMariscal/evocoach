/**
 * «La última vez» de un ejercicio (T5.5, ADR 0054). TypeScript puro: lo que el cliente hizo de ese ejercicio en su último entreno
 * TERMINADO del mismo día de la rutina, para tenerlo delante al registrar las series de hoy.
 */

import type { SetLog } from './session';

/** Una serie de un entreno anterior: solo lo que se enseña. */
export type PastSet = Pick<SetLog, 'routineExerciseId' | 'setIndex' | 'reps' | 'weightKg'>;

/** Un entreno terminado de antes, con sus series. */
export type PastWorkout = {
  readonly id: string;
  /** El día del dispositivo en que se hizo (`YYYY-MM-DD`). */
  readonly localDate: string;
  readonly sets: readonly PastSet[];
};

export type LastTime = {
  readonly localDate: string;
  /** Las series de ese ejercicio en aquel entreno, por número de serie (nunca vacío). */
  readonly sets: readonly PastSet[];
};

/** La serie con ese número de la última vez, o `null` si aquella vez no se hizo. */
export function previousSet(lastTime: LastTime | null, setIndex: number): PastSet | null {
  return lastTime?.sets.find((set) => set.setIndex === setIndex) ?? null;
}

/**
 * Lo que se hizo de un ejercicio la última vez que se hizo: del entreno más reciente (por día; con el mismo día, el primero de la
 * lista) en el que hay series de ESE ejercicio. Un entreno en que se saltó ese ejercicio no cuenta: se mira el anterior. `null` si
 * nunca se hizo.
 */
export function lastTimeFor(
  history: readonly PastWorkout[],
  routineExerciseId: string,
): LastTime | null {
  const recentFirst = [...history].sort((a, b) =>
    a.localDate < b.localDate ? 1 : a.localDate > b.localDate ? -1 : 0,
  );
  for (const workout of recentFirst) {
    const sets = workout.sets
      .filter((set) => set.routineExerciseId === routineExerciseId)
      .sort((a, b) => a.setIndex - b.setIndex);
    if (sets.length > 0) {
      return { localDate: workout.localDate, sets };
    }
  }
  return null;
}
