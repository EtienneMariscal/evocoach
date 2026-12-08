import { compareEntries, type OutboxEntry } from './outbox-entry';

/** Cuánto se guarda una definitiva (`failed`) a la vista de la persona antes de borrarla: 30 días (plan §3.5). */
export const FAILED_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

/** Una fila está BLOQUEADA si hay otra más antigua con su misma clave: el orden por entidad exige que esa salga antes. */
export function isBlocked(entry: OutboxEntry, entries: readonly OutboxEntry[]): boolean {
  return entries.some(
    (other) => other.entityKey === entry.entityKey && compareEntries(other, entry) < 0,
  );
}

/** La primera fila de cada clave, por orden de creación: las únicas que pueden enviarse (las demás esperan a su antecesora). */
function chainHeads(entries: readonly OutboxEntry[]): OutboxEntry[] {
  const heads = new Map<string, OutboxEntry>();
  for (const entry of entries) {
    const head = heads.get(entry.entityKey);
    if (head === undefined || compareEntries(entry, head) < 0) {
      heads.set(entry.entityKey, entry);
    }
  }
  return [...heads.values()].sort(compareEntries);
}

/**
 * La siguiente fila que el procesador debe enviar, o `null` si no hay ninguna. El orden está garantizado POR ENTIDAD, no
 * global: solo se puede enviar la primera fila de cada clave, y solo si está `pending` y ya toca. Así una fila definitiva
 * (`failed`) o que espera su turno bloquea las posteriores de SU clave (no se envía la serie antes que su entreno) y no las de
 * las demás. De las que pueden salir gana la más antigua. Mientras haya una `sending` no sale ninguna: un único procesador
 * (single-flight).
 */
export function selectNext(entries: readonly OutboxEntry[], now: number): OutboxEntry | null {
  if (entries.some((entry) => entry.status === 'sending')) {
    return null;
  }
  return (
    chainHeads(entries).find((head) => head.status === 'pending' && head.nextAttemptAt <= now) ??
    null
  );
}

/**
 * Cuándo conviene despertar al procesador: el instante más próximo, en el futuro, en que alguna fila enviable podrá salir. `null`
 * si no hay ninguna esperando (o si hay una enviándose: al acabar se vuelve a mirar). Una fila que ya toca no cuenta: esa se
 * envía ahora con `selectNext`.
 */
export function nextDueAt(entries: readonly OutboxEntry[], now: number): number | null {
  if (entries.some((entry) => entry.status === 'sending')) {
    return null;
  }
  const waiting = chainHeads(entries)
    .filter((head) => head.status === 'pending' && head.nextAttemptAt > now)
    .map((head) => head.nextAttemptAt);
  return waiting.length === 0 ? null : Math.min(...waiting);
}

/** Los ids de las definitivas que llevan 30 días o más a la vista: se borran. */
export function expiredFailedIds(entries: readonly OutboxEntry[], now: number): string[] {
  return entries
    .filter(
      (entry) =>
        entry.status === 'failed' &&
        entry.failedAt !== null &&
        now - entry.failedAt >= FAILED_RETENTION_MS,
    )
    .map((entry) => entry.id);
}
