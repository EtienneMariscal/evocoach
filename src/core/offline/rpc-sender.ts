import { execute } from '@/core/supabase/execute';
import type { Database } from '@/core/supabase/database.types';

import type { OutboxSender } from './sync-engine';
import { parseSyncWrite } from './sync-writes';

type Functions = Database['public']['Functions'];
type Reply = PromiseLike<{ data: unknown; error: unknown }>;

/**
 * Los argumentos de cada llamada que sabe hacer el emisor. Casi todos son los que generó la base (`database.types.ts`: un cambio de la
 * RPC rompe aquí al compilar), con dos excepciones: `upsert_workout_log` admite `null` en las dos horas (un entreno en curso no ha
 * terminado; el generador no marca nulos los argumentos de una función) y `delete_workout_log` no es una RPC (ver abajo).
 */
type SyncRpcArgs = {
  readonly upsert_meal_completion: Functions['upsert_meal_completion']['Args'];
  readonly delete_meal_completion: Functions['delete_meal_completion']['Args'];
  readonly upsert_measurement: Functions['upsert_measurement']['Args'];
  readonly upsert_workout_log: Omit<
    Functions['upsert_workout_log']['Args'],
    'p_started_at' | 'p_finished_at'
  > & { readonly p_started_at: string | null; readonly p_finished_at: string | null };
  readonly upsert_set_logs: Functions['upsert_set_logs']['Args'];
  readonly delete_set_log: Functions['delete_set_log']['Args'];
  readonly submit_checkin: Functions['submit_checkin']['Args'];
  /** NO es una RPC: un `DELETE` directo de `workout_logs` (solo EN CURSO) bajo RLS; en cascada se van sus series. */
  readonly delete_workout_log: { readonly p_id: string };
};

/** Las llamadas de sincronización (migración 022) que sabe hacer el emisor. Una entidad nueva de la cola añade las suyas aquí. */
export type SyncRpcName = keyof SyncRpcArgs;

/**
 * Lo único que el emisor pide al cliente de Supabase: una función por llamada, con sus argumentos y una señal para abortar. Así se
 * prueba con uno de mentira y `core/offline` no depende de cómo se obtiene el cliente real (`supabaseRpcClient` de `runtime.ts`).
 */
export type RpcClient = {
  readonly [Name in SyncRpcName]: (args: SyncRpcArgs[Name], signal: AbortSignal) => Reply;
};

/**
 * El `send` de la outbox (T6.6, ADR 0002): reparte cada fila por `entity` y `op` a su RPC de la migración 022. Todas son
 * idempotentes y de último escritor gana, así que reenviar una fila cuyo resultado no llegó a conocerse es seguro (el motor lo
 * hace). Lanza si falla: el `AppError` del código de la RPC (`forbidden`, `plan_archived`, `validation`, `conflict`…) o el de
 * la red; el motor lo clasifica (un 5xx o la red se reintentan, un rechazo definitivo deja la fila en `failed`).
 *
 * Una fila que no se entiende (entidad u operación que esta versión no conoce, o un `payload` que no cumple el contrato) lanza
 * `validation`: es un rechazo definitivo, no un envío roto que reintentar para siempre. Los argumentos son los del contrato con el
 * prefijo `p_` de la RPC.
 */
export function createRpcSender(client: RpcClient): OutboxSender {
  return async (entry, { signal }) => {
    const write = parseSyncWrite(entry);
    switch (write.entity) {
      case 'meal_completion':
        if (write.op === 'upsert') {
          await execute(() =>
            client.upsert_meal_completion(
              {
                p_id: write.payload.id,
                p_meal_id: write.payload.meal_id,
                p_local_date: write.payload.local_date,
                p_status: write.payload.status,
                p_client_updated_at: write.payload.client_updated_at,
              },
              signal,
            ),
          );
        } else {
          await execute(() =>
            client.delete_meal_completion(
              {
                p_meal_id: write.payload.meal_id,
                p_local_date: write.payload.local_date,
                p_client_updated_at: write.payload.client_updated_at,
              },
              signal,
            ),
          );
        }
        return;
      case 'measurement':
        await execute(() =>
          client.upsert_measurement(
            {
              p_id: write.payload.id,
              p_type: write.payload.type,
              p_local_date: write.payload.local_date,
              p_value: write.payload.value,
              p_client_updated_at: write.payload.client_updated_at,
              // La nota es opcional y la app aún no la pide: solo viaja si hay.
              ...(typeof write.payload.note === 'string' ? { p_note: write.payload.note } : {}),
            },
            signal,
          ),
        );
        return;
      case 'workout':
        if (write.op === 'upsert') {
          await execute(() =>
            client.upsert_workout_log(
              {
                p_id: write.payload.id,
                p_plan_day_id: write.payload.plan_day_id,
                p_local_date: write.payload.local_date,
                p_status: write.payload.status,
                p_started_at: write.payload.started_at,
                p_finished_at: write.payload.finished_at,
                p_client_updated_at: write.payload.client_updated_at,
                // Las notas son opcionales y la app aún no las pide: solo viajan si hay.
                ...(typeof write.payload.notes === 'string'
                  ? { p_notes: write.payload.notes }
                  : {}),
              },
              signal,
            ),
          );
        } else {
          await execute(() => client.delete_workout_log({ p_id: write.payload.id }, signal));
        }
        return;
      case 'workout_set':
        if (write.op === 'upsert') {
          // La RPC guarda un lote (1 a 200): cada fila de la cola es un lote de UNA, así una serie mala no tira las demás.
          await execute(() => client.upsert_set_logs({ p_sets: [write.payload] }, signal));
        } else {
          await execute(() =>
            client.delete_set_log(
              {
                p_workout_log_id: write.payload.workout_log_id,
                p_routine_exercise_id: write.payload.routine_exercise_id,
                p_set_index: write.payload.set_index,
                p_client_updated_at: write.payload.client_updated_at,
              },
              signal,
            ),
          );
        }
        return;
      case 'checkin':
        // Reenviarlo es inocuo: si el servidor ya lo tiene, `already_submitted` se trata como hecho (`classifyFailure`).
        await execute(() =>
          client.submit_checkin(
            {
              p_checkin_id: write.payload.checkin_id,
              p_answers: write.payload.answers,
              // La hora a la que lo envió el dispositivo (puede ser mucho antes de sincronizar); sin ella, la del servidor.
              ...(typeof write.payload.submitted_at === 'string'
                ? { p_submitted_at: write.payload.submitted_at }
                : {}),
            },
            signal,
          ),
        );
        return;
    }
  };
}
