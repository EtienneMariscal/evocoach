import type { AppErrorCode } from '@/core/errors';

/**
 * Los tres estados de una fila de la outbox (T6.1, ADR 0002). Una escritura que sale bien se BORRA: no hay estado «hecha».
 *   pending  espera su turno (recién creada, o tras un fallo pasajero, con `nextAttemptAt` en el futuro)
 *   sending  el procesador la ha cogido y la está enviando
 *   failed   el servidor la rechazó de forma definitiva: se queda a la vista (reintentar o descartar) hasta que caduca
 */
export const OUTBOX_STATUSES = ['pending', 'sending', 'failed'] as const;
export type OutboxStatus = (typeof OUTBOX_STATUSES)[number];

/**
 * Una escritura del cliente pendiente de llegar al servidor. Todos los tiempos son milisegundos Unix (`Date.now()`): el dominio no
 * mira el reloj, quien llama pasa `now`.
 *
 * `payload` es el JSON de la escritura (ya validado con Zod por quien la encola y al leerla de SQLite): este dominio no lo
 * interpreta. `lastError` es SOLO un código del catálogo de errores, nunca el mensaje del servidor (puede repetir datos de salud,
 * CLAUDE.md regla 4).
 */
export type OutboxEntry = {
  /** El id de la fila (UUIDv7), no el del registro que lleva dentro: ese va en el `payload` y es lo que hace idempotente reenviar. */
  readonly id: string;
  /** La cuenta a la que pertenece: hay una base SQLite por usuario, así que todas las filas de una lista son de la misma. */
  readonly userId: string;
  /** El tipo de registro (`meal_completion`, `weight`…). */
  readonly entity: string;
  /** Qué cosas van EN ORDEN entre sí: dos filas con la misma clave se envían una tras otra, por orden de creación. */
  readonly entityKey: string;
  /** Qué hay que hacer con él (`upsert`, `delete`…). */
  readonly op: string;
  readonly payload: string;
  readonly createdAt: number;
  /** Cuántas veces ha fallado ya (sin contar que la sesión haya caducado, que no es culpa de la fila). */
  readonly attempts: number;
  /** Desde cuándo se puede enviar. */
  readonly nextAttemptAt: number;
  readonly status: OutboxStatus;
  readonly lastError: AppErrorCode | null;
  /** Cuándo pasó a `failed` (para que caduque); `null` en cualquier otro estado. */
  readonly failedAt: number | null;
};

export type NewOutboxEntry = Pick<
  OutboxEntry,
  'id' | 'userId' | 'entity' | 'entityKey' | 'op' | 'payload'
>;

/** Una escritura recién hecha por la persona: pendiente, sin intentos y lista para enviarse ya. */
export function createEntry(input: NewOutboxEntry, now: number): OutboxEntry {
  return {
    id: input.id,
    userId: input.userId,
    entity: input.entity,
    entityKey: input.entityKey,
    op: input.op,
    payload: input.payload,
    createdAt: now,
    attempts: 0,
    nextAttemptAt: now,
    status: 'pending',
    lastError: null,
    failedAt: null,
  };
}

/** El orden de la cola: por creación y, si es la misma milésima, por id (UUIDv7: también por creación). */
export function compareEntries(a: OutboxEntry, b: OutboxEntry): number {
  if (a.createdAt !== b.createdAt) {
    return a.createdAt - b.createdAt;
  }
  if (a.id === b.id) {
    return 0;
  }
  return a.id < b.id ? -1 : 1;
}
