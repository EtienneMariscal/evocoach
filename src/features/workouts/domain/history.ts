/**
 * Historial de entrenos del cliente (T5.8, ADR 0055). TypeScript puro. La lista de los entrenos TERMINADOS, con lo justo para
 * una fila (qué día, cuándo, cuánto duró, cuántas series): el detalle de cada uno es el resumen de T5.5.
 */

/** Cuántos entrenos terminados se leen: los más recientes. Sin paginar; la pantalla avisa cuando se llega al tope. */
export const WORKOUT_HISTORY_LIMIT = 100;

/** Un entreno terminado, resumido para una fila de la lista. */
export type WorkoutHistoryEntry = {
  readonly id: string;
  /** El día de la rutina (`plan_days.id`): sirve para ponerle nombre y abrir su resumen si la rutina vigente aún lo tiene. */
  readonly planDayId: string;
  /** El día del dispositivo en que se empezó (`YYYY-MM-DD`). */
  readonly localDate: string;
  /** ISO 8601. */
  readonly startedAt: string | null;
  /** ISO 8601. */
  readonly finishedAt: string | null;
  /** Cuántas series se registraron (de cualquier ejercicio). */
  readonly setCount: number;
};

/** El instante de una hora ISO 8601 para ordenar; una que no se lee cuenta como la más antigua. */
function instantOf(value: string | null): number {
  const parsed = value === null ? Number.NaN : Date.parse(value);
  return Number.isNaN(parsed) ? Number.NEGATIVE_INFINITY : parsed;
}

/**
 * Los entrenos del más reciente al más antiguo: por día y, dentro de un mismo día, por la hora a la que terminaron (el último que
 * se terminó, el primero). La base ya los devuelve así, pero la lista no depende de ello. No toca el original.
 */
export function sortWorkoutHistory(
  entries: readonly WorkoutHistoryEntry[],
): readonly WorkoutHistoryEntry[] {
  return [...entries].sort((a, b) => {
    if (a.localDate !== b.localDate) {
      return a.localDate < b.localDate ? 1 : -1;
    }
    const byFinish = instantOf(b.finishedAt) - instantOf(a.finishedAt);
    // `-Infinity - -Infinity` es NaN: dos horas ilegibles empatan.
    return Number.isNaN(byFinish) ? 0 : byFinish;
  });
}

/** Si la lista llegó al tope de lo que se lee: puede haber entrenos más antiguos que no se enseñan. */
export function mayHaveOlderWorkouts(entries: readonly WorkoutHistoryEntry[]): boolean {
  return entries.length >= WORKOUT_HISTORY_LIMIT;
}

/** Cuántos entrenos enseña de una vez la ficha del profesional (T5.10): «Ver más» enseña otros tantos. */
export const CLIENT_HISTORY_PAGE = 10;

/**
 * Los primeros `count` entrenos de una lista ya ordenada y si quedan más por enseñar (la ficha del profesional no pinta los cien de
 * golpe). No toca el original.
 */
export function pageOfWorkouts(
  entries: readonly WorkoutHistoryEntry[],
  count: number,
): { readonly visible: readonly WorkoutHistoryEntry[]; readonly hasMore: boolean } {
  return { visible: entries.slice(0, count), hasMore: entries.length > count };
}
