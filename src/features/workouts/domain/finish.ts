/**
 * Terminar un entreno (T5.5, ADR 0054). TypeScript puro. Cuándo se puede terminar y con qué hora, y cuánto duró.
 */

import type { SetLog } from './session';

/** Lo más que puede durar un entreno para la base (`workout_logs_duration`: el fin no pasa de 24 h tras el inicio). */
export const MAX_WORKOUT_MS = 24 * 60 * 60 * 1000;

const MS_PER_SECOND = 1000;
const SECONDS_PER_MINUTE = 60;
const MINUTES_PER_HOUR = 60;

/** Un entreno sin ninguna serie registrada no se termina (no hay nada que contar): se descarta. */
export function canFinish(sets: readonly SetLog[]): boolean {
  return sets.length > 0;
}

/**
 * La hora (ISO 8601) con la que se termina un entreno que empezó en `startedAt`: ahora, pero nunca antes del inicio ni más de 24 h
 * después (la base rechaza las dos cosas). Un entreno abandonado se puede así cerrar igualmente, con la duración máxima. Si
 * `startedAt` no es una fecha válida, ahora.
 */
export function finishTime(startedAt: string | null, now: Date): string {
  const start = startedAt === null ? Number.NaN : Date.parse(startedAt);
  if (Number.isNaN(start)) {
    return now.toISOString();
  }
  return new Date(Math.min(Math.max(now.getTime(), start), start + MAX_WORKOUT_MS)).toISOString();
}

/** Los segundos que duró un entreno, o `null` si falta alguna hora o no son fechas (o el fin va antes del inicio). */
export function durationSeconds(
  startedAt: string | null,
  finishedAt: string | null,
): number | null {
  if (startedAt === null || finishedAt === null) {
    return null;
  }
  const elapsed = Date.parse(finishedAt) - Date.parse(startedAt);
  return Number.isNaN(elapsed) || elapsed < 0 ? null : Math.floor(elapsed / MS_PER_SECOND);
}

/** Una duración en horas y minutos enteros (los segundos de más se descartan): 3 725 s son 1 h 2 min. */
export function durationParts(totalSeconds: number): { hours: number; minutes: number } {
  const totalMinutes = Math.floor(totalSeconds / SECONDS_PER_MINUTE);
  return {
    hours: Math.floor(totalMinutes / MINUTES_PER_HOUR),
    minutes: totalMinutes % MINUTES_PER_HOUR,
  };
}
