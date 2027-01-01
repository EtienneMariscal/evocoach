/**
 * El tiempo que lleva un entreno en curso (ADR 0110). TypeScript puro. Se calcula contra el reloj desde la hora de inicio, así que no se
 * pierde nada con la app en segundo plano.
 */

import { MAX_WORKOUT_MS } from './finish';
import { formatClock } from './rest-timer';

const MS_PER_SECOND = 1000;
const SECONDS_PER_HOUR = 3600;

/**
 * Los segundos que han pasado desde `startedAt`, nunca negativos (el reloj del móvil puede ir por detrás) ni más de 24 h (con lo que se
 * cerraría, `finishTime`). `null` si no hay hora de inicio o no es una fecha.
 */
export function elapsedSeconds(startedAt: string | null, now: number): number | null {
  const start = startedAt === null ? Number.NaN : Date.parse(startedAt);
  if (Number.isNaN(start)) {
    return null;
  }
  return Math.floor(Math.min(Math.max(now - start, 0), MAX_WORKOUT_MS) / MS_PER_SECOND);
}

/** `32:14` y, desde una hora, `1:02:14`. */
export function formatElapsed(totalSeconds: number): string {
  const hours = Math.floor(totalSeconds / SECONDS_PER_HOUR);
  const rest = formatClock(totalSeconds % SECONDS_PER_HOUR);
  return hours === 0 ? rest : `${hours}:${rest.padStart('00:00'.length, '0')}`;
}
