/**
 * Las escrituras guardadas en el dispositivo tal como se le enseñan a la persona (T6.9): qué son, en qué punto van y qué se puede
 * hacer con ellas. TypeScript puro; la cola vive en `core/offline`. Nunca se enseña el contenido de una fila (salud, regla 4 de
 * `CLAUDE.md`): solo qué tipo de registro es y de qué día.
 */

import type { AppErrorCode } from '@/core/errors';
import { localDateToDate } from '@/core/utils/local-date';

/** Lo que este dominio necesita saber de una fila de la outbox (`OutboxEntry` de `core/offline` lo cumple). */
export type QueueEntryLike = {
  readonly id: string;
  readonly entity: string;
  readonly op: string;
  readonly payload: string;
  readonly createdAt: number;
  readonly attempts: number;
  readonly status: 'pending' | 'sending' | 'failed';
  readonly lastError: AppErrorCode | null;
};

/** Qué se escribió, en palabras de la persona. `unknown`: una entidad u operación que esta versión de la app no conoce. */
export type EntryTitle =
  | 'meal_done'
  | 'meal_undone'
  | 'weight'
  | 'measurement'
  | 'workout'
  | 'workout_discarded'
  | 'workout_set'
  | 'workout_set_removed'
  | 'checkin'
  | 'unknown';

export type EntryDescription = {
  readonly title: EntryTitle;
  /** El día (`local_date`) al que se refiere el registro, si la fila lo lleva. */
  readonly localDate: string | null;
};

function payloadObject(payload: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(payload);
    return typeof value === 'object' && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function titleOf(entity: string, op: string, data: Record<string, unknown> | null): EntryTitle {
  switch (entity) {
    case 'meal_completion':
      return op === 'upsert' ? 'meal_done' : op === 'delete' ? 'meal_undone' : 'unknown';
    case 'measurement':
      if (op !== 'upsert') {
        return 'unknown';
      }
      return data?.type === 'weight' ? 'weight' : 'measurement';
    case 'workout':
      return op === 'upsert' ? 'workout' : op === 'delete' ? 'workout_discarded' : 'unknown';
    case 'workout_set':
      return op === 'upsert' ? 'workout_set' : op === 'delete' ? 'workout_set_removed' : 'unknown';
    case 'checkin':
      return op === 'submit' ? 'checkin' : 'unknown';
    default:
      return 'unknown';
  }
}

/**
 * Qué es una fila: su título y el día al que se refiere. Nunca lanza: una fila de otra versión, o con la carga dañada, es `unknown`
 * (la pantalla la enseña igualmente y se puede descartar). Solo se lee de la carga el tipo de medida y el día, nada más.
 */
export function describeEntry(
  entry: Pick<QueueEntryLike, 'entity' | 'op' | 'payload'>,
): EntryDescription {
  const data = payloadObject(entry.payload);
  const day = data?.local_date;
  const localDate = typeof day === 'string' && localDateToDate(day) !== null ? day : null;
  return { title: titleOf(entry.entity, entry.op, data), localDate };
}

/**
 *   failed    el servidor la rechazó para siempre: la persona decide
 *   sending   va de camino
 *   retrying  falló de forma pasajera (red, servidor) y espera para volver a intentarlo
 *   queued    espera su turno, sin haber fallado
 */
export type EntryProgress = 'failed' | 'sending' | 'retrying' | 'queued';

export function entryProgress(entry: Pick<QueueEntryLike, 'status' | 'lastError'>): EntryProgress {
  if (entry.status === 'failed') {
    return 'failed';
  }
  if (entry.status === 'sending') {
    return 'sending';
  }
  return entry.lastError === null ? 'queued' : 'retrying';
}

/**
 * Solo las rechazadas se pueden reintentar o descartar a mano. Las demás salen solas: descartar una que la persona cree guardada
 * sería perder un registro sin que lo sepa, y una `sending` ya va de camino (el dominio de la cola no deja descartarla).
 */
export function canResolve(entry: Pick<QueueEntryLike, 'status'>): boolean {
  return entry.status === 'failed';
}

/** Las que piden una decisión, primero; dentro de cada grupo, el orden en que se hicieron (la más antigua arriba). */
export function orderForDisplay<Entry extends QueueEntryLike>(entries: readonly Entry[]): Entry[] {
  const rank = (entry: Entry): number => (entry.status === 'failed' ? 0 : 1);
  return [...entries].sort(
    (a, b) =>
      rank(a) - rank(b) || a.createdAt - b.createdAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
}

/** El instante de la última lectura del snapshot (`SnapshotMeta.fetchedAt`), o `null` si no hay o no es una fecha. */
export function lastSyncedAt(fetchedAt: string | null | undefined): Date | null {
  if (fetchedAt === null || fetchedAt === undefined) {
    return null;
  }
  const date = new Date(fetchedAt);
  return Number.isNaN(date.getTime()) ? null : date;
}
