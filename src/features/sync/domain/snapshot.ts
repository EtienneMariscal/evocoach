/**
 * El prefetch del snapshot del cliente (T6.8, ADR 0002 «Actualización (T6.8)»). TypeScript puro: qué días se piden, cuándo toca
 * volver a pedirlos y cómo se sabe que un plan cambió (su `version`, que sube al publicar). Qué se hace con lo que llega lo decide
 * cada feature (`today`, `workouts`) y el orden de las llamadas, `hooks/prefetch-snapshot.ts`.
 */

import { MAX_SNAPSHOT_SPAN_DAYS, type ClientSnapshot } from '@contracts/sync';
import { z } from 'zod';

import { addDays, daysBetween } from '@/core/utils/local-date';

/** Cuántos días antes y después de hoy se piden (plan §3.5: hoy ± 7). La RPC admite hasta 62 entre los extremos. */
export const SNAPSHOT_WINDOW_DAYS = 7;

/**
 * Lo menos que pasa entre dos lecturas del snapshot (salvo la del arranque): volver a primer plano varias veces seguidas, o que la red
 * parpadee, no pide el snapshot cada vez.
 */
export const SNAPSHOT_MIN_INTERVAL_MS = 60_000;

/** Los días que se piden, los dos extremos incluidos. */
export type SnapshotWindow = { readonly from: string; readonly to: string };

/** La ventana de hoy ± `SNAPSHOT_WINDOW_DAYS`, o `null` si `today` no es una fecha válida. */
export function snapshotWindow(
  today: string,
  days: number = SNAPSHOT_WINDOW_DAYS,
): SnapshotWindow | null {
  const from = addDays(today, -days);
  const to = addDays(today, days);
  return from === null || to === null ? null : { from, to };
}

/**
 * Cada día de la ventana, de `from` a `to` (los dos incluidos). Vacío si no son fechas, la ventana está al revés o pasa de
 * `MAX_SNAPSHOT_SPAN_DAYS` (lo que el servidor acepta pedir): una respuesta con un rango absurdo no puede llenar la caché de días.
 */
export function daysOfWindow(window: SnapshotWindow): readonly string[] {
  const span = daysBetween(window.from, window.to);
  if (span === null || span > MAX_SNAPSHOT_SPAN_DAYS) {
    return [];
  }
  const days: string[] = [];
  for (let offset = 0; offset <= span; offset += 1) {
    const day = addDays(window.from, offset);
    if (day !== null) {
      days.push(day);
    }
  }
  return days;
}

/**
 * Cuándo toca pedir el snapshot: siempre la primera vez (`lastAttemptAt` nulo: el arranque), y después pasado
 * `SNAPSHOT_MIN_INTERVAL_MS` desde el último intento (con éxito o sin él: un fallo que no es de red no debe reintentarse sin parar).
 * Un reloj que va hacia atrás (`now` anterior al último intento) no bloquea para siempre: se vuelve a pedir.
 */
export function shouldFetchSnapshot(lastAttemptAt: number | null, now: number): boolean {
  if (lastAttemptAt === null) {
    return true;
  }
  const elapsed = now - lastAttemptAt;
  return elapsed < 0 || elapsed >= SNAPSHOT_MIN_INTERVAL_MS;
}

/** Lo que identifica una versión de un plan: su id (publicar uno nuevo archiva el anterior) y su `version` (sube al republicar). */
export type PlanStamp = { readonly id: string; readonly version: number };

/** Los sellos de la dieta y de la rutina ACTIVAS; `null` = ese tipo de plan no existe. */
export type PlanStamps = {
  readonly diet: PlanStamp | null;
  readonly routine: PlanStamp | null;
};

/** Qué planes cambiaron desde la última vez. */
export type PlanChanges = { readonly diet: boolean; readonly routine: boolean };

/** Los sellos de los planes activos de un snapshot. */
export function planStamps(snapshot: Pick<ClientSnapshot, 'plans'>): PlanStamps {
  const stampOf = (kind: 'diet' | 'routine'): PlanStamp | null => {
    const plan = snapshot.plans.find((candidate) => candidate.kind === kind);
    return plan === undefined ? null : { id: plan.id, version: plan.version };
  };
  return { diet: stampOf('diet'), routine: stampOf('routine') };
}

function sameStamp(a: PlanStamp | null, b: PlanStamp | null): boolean {
  if (a === null || b === null) {
    return a === b;
  }
  return a.id === b.id && a.version === b.version;
}

/**
 * Qué planes hay que volver a leer: los que no tienen sello guardado (nunca se leyeron con este mecanismo, o lo guardado no se
 * entiende) y los que ya no tienen el mismo id y versión. Un plan que desaparece (`null`) también cuenta como cambio: la caché debe
 * pasar a «sin plan».
 */
export function changedPlans(previous: PlanStamps | null, current: PlanStamps): PlanChanges {
  return {
    diet: previous === null || !sameStamp(previous.diet, current.diet),
    routine: previous === null || !sameStamp(previous.routine, current.routine),
  };
}

const stampSchema = z.object({ id: z.string(), version: z.number().int().min(1) });

const metaSchema = z.object({
  fetchedAt: z.string(),
  from: z.string(),
  to: z.string(),
  plans: z.object({ diet: stampSchema.nullable(), routine: stampSchema.nullable() }),
});

/**
 * Lo que se apunta de la última lectura del snapshot de la cuenta (en la caché de consultas, que se persiste): cuándo se hizo, qué
 * días cubría y los sellos de los planes que se leyeron. De ahí sale también la «última sincronización» de T6.9.
 */
export type SnapshotMeta = {
  readonly fetchedAt: string;
  readonly from: string;
  readonly to: string;
  readonly plans: PlanStamps;
};

/** Lee lo guardado como `SnapshotMeta`; `null` si no hay nada o no tiene esa forma (una versión vieja, un disco dañado). */
export function parseSnapshotMeta(value: unknown): SnapshotMeta | null {
  const parsed = metaSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}
