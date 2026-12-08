import { z } from 'zod';

import { isAppErrorCode, type AppErrorCode } from '@/core/errors';

import { OUTBOX_STATUSES, type OutboxEntry, type OutboxStatus } from './domain';
import type { SqlValue } from './sql-database';

/**
 * Una fila de la tabla `outbox` tal como sale de SQLite (columnas en `snake_case`). Se valida al leerla: la base es un borde
 * (un fichero que pudo escribir otra versión de la app o quedar a medias), y una fila que no cumpla se descarta en vez de
 * llevar al motor a enviar basura.
 */
const outboxRowSchema = z.object({
  id: z.string().min(1),
  user_id: z.string().min(1),
  entity: z.string().min(1),
  entity_key: z.string().min(1),
  op: z.string().min(1),
  payload: z.string(),
  created_at: z.number().int().nonnegative(),
  attempts: z.number().int().nonnegative(),
  next_attempt_at: z.number().int(),
  status: z.enum(OUTBOX_STATUSES),
  last_error: z.string().nullable(),
  failed_at: z.number().int().nullable(),
});

/**
 * Un código de error de una versión de la app que ya no existe (o de una más nueva) no es motivo para perder la fila: se lee
 * como `unknown`, que tiene texto propio en la interfaz.
 */
function readLastError(value: string | null): AppErrorCode | null {
  if (value === null) {
    return null;
  }
  return isAppErrorCode(value) ? value : 'unknown';
}

/** La fila de dominio de una de SQLite, o `null` si no cumple el esquema. */
export function rowToEntry(row: unknown): OutboxEntry | null {
  const parsed = outboxRowSchema.safeParse(row);
  if (!parsed.success) {
    return null;
  }
  const value = parsed.data;
  return {
    id: value.id,
    userId: value.user_id,
    entity: value.entity,
    entityKey: value.entity_key,
    op: value.op,
    payload: value.payload,
    createdAt: value.created_at,
    attempts: value.attempts,
    nextAttemptAt: value.next_attempt_at,
    status: value.status,
    lastError: readLastError(value.last_error),
    failedAt: value.failed_at,
  };
}

function entryToRow(entry: OutboxEntry): Record<keyof z.infer<typeof outboxRowSchema>, SqlValue> {
  return {
    id: entry.id,
    user_id: entry.userId,
    entity: entry.entity,
    entity_key: entry.entityKey,
    op: entry.op,
    payload: entry.payload,
    created_at: entry.createdAt,
    attempts: entry.attempts,
    next_attempt_at: entry.nextAttemptAt,
    status: entry.status,
    last_error: entry.lastError,
    failed_at: entry.failedAt,
  };
}

/**
 * Si la fila se podrá volver a leer tal como se escribe. Se comprueba al encolar: una fila con una cadena vacía o un instante
 * con decimales llegaría a la base (SQLite no se queja) pero `rowToEntry` la descartaría al leerla, y la escritura de la
 * persona se perdería sin avisar.
 */
export function isStorable(entry: OutboxEntry): boolean {
  return outboxRowSchema.safeParse(entryToRow(entry)).success;
}

/** Los parámetros del `INSERT` de una fila, en el orden de `INSERT_OUTBOX_SQL`. */
export function entryToInsertParams(entry: OutboxEntry): SqlValue[] {
  const row = entryToRow(entry);
  return [
    row.id,
    row.user_id,
    row.entity,
    row.entity_key,
    row.op,
    row.payload,
    row.created_at,
    row.attempts,
    row.next_attempt_at,
    row.status,
    row.last_error,
    row.failed_at,
  ];
}

export const INSERT_OUTBOX_SQL = `insert into outbox (
  id, user_id, entity, entity_key, op, payload, created_at, attempts, next_attempt_at, status, last_error, failed_at
) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;

/** Solo cambian estas columnas: la identidad de la fila (id, usuario, entidad, clave, operación, carga) no se toca nunca. */
export const UPDATE_OUTBOX_SQL = `update outbox set
  status = ?, attempts = ?, next_attempt_at = ?, last_error = ?, failed_at = ?
where id = ?`;

/** Los parámetros del `UPDATE` de una fila, en el orden de `UPDATE_OUTBOX_SQL`. */
export function entryToUpdateParams(entry: OutboxEntry): SqlValue[] {
  return [
    entry.status,
    entry.attempts,
    entry.nextAttemptAt,
    entry.lastError,
    entry.failedAt,
    entry.id,
  ];
}

const countRowSchema = z.object({
  status: z.enum(OUTBOX_STATUSES),
  n: z.number().int().nonnegative(),
});

/** Cuántas filas hay en cada estado, a partir de las filas de `select status, count(*) as n … group by status`. */
export function rowsToCounts(rows: unknown[]): Record<OutboxStatus, number> {
  const counts: Record<OutboxStatus, number> = { pending: 0, sending: 0, failed: 0 };
  for (const row of rows) {
    const parsed = countRowSchema.safeParse(row);
    if (parsed.success) {
      counts[parsed.data.status] = parsed.data.n;
    }
  }
  return counts;
}
