/**
 * Temporizador de descanso entre series (T5.4, ADR 0052). TypeScript puro. El tiempo se guarda como el INSTANTE en que acaba
 * (milisegundos Unix) y lo que queda se calcula contra el reloj: así, si la app pasa un rato en segundo plano, al volver el
 * contador ya marca lo que de verdad queda y no lo que contaban los segundos que se perdieron.
 */

/** Lo que suman y restan los botones «+15 s» y «−15 s». */
export const REST_STEP_SECONDS = 15;

const MS_PER_SECOND = 1000;
const SECONDS_PER_MINUTE = 60;

/**
 * Los segundos de descanso que hay que poner en marcha al guardar una serie nueva: `null` (ninguno) si el profesional no fijó
 * descanso o lo dejó en 0 (no hay nada que esperar: un reloj en «0:00 · Descanso terminado» solo estorbaría).
 */
export function restToStart(restSeconds: number | null): number | null {
  return restSeconds !== null && restSeconds > 0 ? restSeconds : null;
}

/** Los segundos que quedan hasta `endsAt`, redondeados hacia arriba (con 200 ms por delante aún se ve «0:01») y nunca negativos. */
export function secondsLeft(endsAt: number, now: number): number {
  return Math.max(0, Math.ceil((endsAt - now) / MS_PER_SECOND));
}

/** El instante en que acaba un descanso de `seconds` que empieza ahora. */
export function restEndsAt(now: number, seconds: number): number {
  return now + seconds * MS_PER_SECOND;
}

/**
 * El nuevo final al alargar el descanso `seconds`: desde el final actual si aún no ha llegado, y desde ahora si ya había acabado
 * (alargar uno terminado empieza otro de esa duración).
 */
export function extendedRestEnd(endsAt: number, now: number, seconds: number): number {
  return Math.max(endsAt, now) + seconds * MS_PER_SECOND;
}

/** El nuevo final al acortar el descanso `seconds`: como pronto, ahora (acaba). */
export function reducedRestEnd(endsAt: number, now: number, seconds: number): number {
  return Math.max(now, endsAt - seconds * MS_PER_SECOND);
}

/** «1:30», «0:05», «12:00»: minutos y segundos con dos cifras. Un valor negativo o que no es finito se lee como 0. */
export function formatClock(totalSeconds: number): string {
  const safe = Number.isFinite(totalSeconds) ? Math.max(0, Math.floor(totalSeconds)) : 0;
  const minutes = Math.floor(safe / SECONDS_PER_MINUTE);
  const seconds = safe % SECONDS_PER_MINUTE;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}
