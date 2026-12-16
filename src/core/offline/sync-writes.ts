import {
  deleteMealCompletionSchema,
  deleteSetLogSchema,
  deleteWorkoutLogSchema,
  setLogSchema,
  submitCheckinSchema,
  upsertMealCompletionSchema,
  upsertMeasurementSchema,
  upsertWorkoutLogSchema,
  type DeleteMealCompletion,
  type DeleteSetLog,
  type DeleteWorkoutLog,
  type SetLog,
  type SubmitCheckin,
  type UpsertMealCompletion,
  type UpsertMeasurement,
  type UpsertWorkoutLog,
} from '@contracts/sync';

import { AppError } from '@/core/errors';

import type { NewOutboxEntry, OutboxEntry } from './domain';

/**
 * Las escrituras del cliente que pasan por la outbox (T6.6, ADR 0002): UN registro, y es la fuente de las dos mitades. Quien
 * escribe (`toNewEntry`) valida el `payload` con el contrato y le da su `entity`, su `op` y la clave de orden; quien envía
 * (`parseSyncWrite`) lo vuelve a validar al sacarlo de la cola (un valor guardado de otra versión o dañado es un rechazo
 * definitivo, no un envío roto). Cada `payload` es EXACTAMENTE lo que pide su RPC (`shared/contracts/sync.ts`, migración 022): el
 * estado completo de la fila, con el `id` del registro (idempotencia) y su `client_updated_at` (último escritor gana).
 *
 * Una entidad nueva = una variante más de `SyncWrite`, su rama en `parseSyncWrite` y `entityKeyOf`, y su RPC en `rpc-sender.ts`.
 */
export type SyncWrite =
  | {
      readonly entity: 'meal_completion';
      readonly op: 'upsert';
      readonly payload: UpsertMealCompletion;
    }
  | {
      readonly entity: 'meal_completion';
      readonly op: 'delete';
      readonly payload: DeleteMealCompletion;
    }
  | {
      /** El peso es una medida más (`type: 'weight'`): un valor por tipo y día. No hay borrado: la app no quita medidas. */
      readonly entity: 'measurement';
      readonly op: 'upsert';
      readonly payload: UpsertMeasurement;
    }
  | {
      /** Empezar, terminar u omitir un entreno: siempre su estado COMPLETO (el día del plan y del calendario no cambian). */
      readonly entity: 'workout';
      readonly op: 'upsert';
      readonly payload: UpsertWorkoutLog;
    }
  | {
      /** Descartar un entreno en curso: un `DELETE` directo (no hay RPC) que se lleva sus series en cascada. */
      readonly entity: 'workout';
      readonly op: 'delete';
      readonly payload: DeleteWorkoutLog;
    }
  | {
      /** Una serie de un entreno, con su estado completo. Se manda como un lote de UNA a `upsert_set_logs`. */
      readonly entity: 'workout_set';
      readonly op: 'upsert';
      readonly payload: SetLog;
    }
  | {
      readonly entity: 'workout_set';
      readonly op: 'delete';
      readonly payload: DeleteSetLog;
    }
  | {
      /** Enviar un check-in: sus respuestas y la hora del dispositivo. Un check-in se envía una sola vez (`submit_checkin`). */
      readonly entity: 'checkin';
      readonly op: 'submit';
      readonly payload: SubmitCheckin;
    };

/**
 * Qué cosas van EN ORDEN entre sí (`entityKey` de la fila): dos escrituras con la misma clave salen una tras otra, por orden de
 * creación; las de claves distintas no se esperan (un rechazo definitivo solo bloquea a las de SU clave). Aquí es la clave natural
 * del registro: marcar y desmarcar la misma comida y día no se cruzan, y una comida mala no frena a las demás.
 */
export function entityKeyOf(write: SyncWrite): string {
  switch (write.entity) {
    case 'meal_completion':
      return `meal_completion:${write.payload.meal_id}:${write.payload.local_date}`;
    case 'measurement':
      return `measurement:${write.payload.type}:${write.payload.local_date}`;
    // UNA clave por entreno para todo lo suyo: el alta antes que sus series (la RPC de series exige que el entreno exista), terminar
    // después de la última serie y descartar al final. Un rechazo definitivo de una fila frena solo lo posterior de ESE entreno.
    case 'workout':
      return `workout:${write.payload.id}`;
    case 'workout_set':
      return `workout:${write.payload.workout_log_id}`;
    // Un envío por check-in: si el servidor lo rechaza, un segundo intento del MISMO check-in espera detrás (se resuelve antes).
    case 'checkin':
      return `checkin:${write.payload.checkin_id}`;
  }
}

/**
 * La fila de la outbox para una escritura. `id` es el de la FILA (un UUIDv7 nuevo: lo pone `enqueueSyncWrite`), no el del registro: ese
 * va dentro del `payload`. Lanza `validation` si el `payload` no cumple el contrato (un fallo del código que escribe, no de la persona).
 */
export function toNewEntry(userId: string, write: SyncWrite, id: string): NewOutboxEntry {
  const parsed = parseSyncWrite({
    entity: write.entity,
    op: write.op,
    payload: JSON.stringify(write.payload),
  });
  return {
    id,
    userId,
    entity: parsed.entity,
    entityKey: entityKeyOf(parsed),
    op: parsed.op,
    payload: JSON.stringify(parsed.payload),
  };
}

/**
 * La escritura que lleva una fila de la cola. Lanza `validation` (rechazo definitivo: repetir no lo arregla) si la entidad o la
 * operación no se conocen, si el JSON no se lee o si el `payload` no cumple el contrato. Nunca repite el contenido en el error.
 */
export function parseSyncWrite(entry: Pick<OutboxEntry, 'entity' | 'op' | 'payload'>): SyncWrite {
  let json: unknown;
  try {
    json = JSON.parse(entry.payload);
  } catch {
    throw new AppError('validation');
  }
  if (entry.entity === 'meal_completion') {
    if (entry.op === 'upsert') {
      const payload = upsertMealCompletionSchema.safeParse(json);
      if (payload.success) {
        return { entity: 'meal_completion', op: 'upsert', payload: payload.data };
      }
    } else if (entry.op === 'delete') {
      const payload = deleteMealCompletionSchema.safeParse(json);
      if (payload.success) {
        return { entity: 'meal_completion', op: 'delete', payload: payload.data };
      }
    }
  }
  if (entry.entity === 'measurement' && entry.op === 'upsert') {
    const payload = upsertMeasurementSchema.safeParse(json);
    if (payload.success) {
      return { entity: 'measurement', op: 'upsert', payload: payload.data };
    }
  }
  if (entry.entity === 'workout') {
    if (entry.op === 'upsert') {
      const payload = upsertWorkoutLogSchema.safeParse(json);
      if (payload.success) {
        return { entity: 'workout', op: 'upsert', payload: payload.data };
      }
    } else if (entry.op === 'delete') {
      const payload = deleteWorkoutLogSchema.safeParse(json);
      if (payload.success) {
        return { entity: 'workout', op: 'delete', payload: payload.data };
      }
    }
  }
  if (entry.entity === 'workout_set') {
    if (entry.op === 'upsert') {
      const payload = setLogSchema.safeParse(json);
      if (payload.success) {
        return { entity: 'workout_set', op: 'upsert', payload: payload.data };
      }
    } else if (entry.op === 'delete') {
      const payload = deleteSetLogSchema.safeParse(json);
      if (payload.success) {
        return { entity: 'workout_set', op: 'delete', payload: payload.data };
      }
    }
  }
  if (entry.entity === 'checkin' && entry.op === 'submit') {
    const payload = submitCheckinSchema.safeParse(json);
    if (payload.success) {
      return { entity: 'checkin', op: 'submit', payload: payload.data };
    }
  }
  throw new AppError('validation');
}
