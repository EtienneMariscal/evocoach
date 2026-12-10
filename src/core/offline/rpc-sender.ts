import { execute } from '@/core/supabase/execute';
import type { Database } from '@/core/supabase/database.types';

import type { OutboxSender } from './sync-engine';
import { parseSyncWrite } from './sync-writes';

type Functions = Database['public']['Functions'];
type Reply = PromiseLike<{ data: unknown; error: unknown }>;

/** Las RPC de sincronización (migración 022) que sabe llamar el emisor. Una entidad nueva de la cola añade las suyas aquí. */
export type SyncRpcName =
  'upsert_meal_completion' | 'delete_meal_completion' | 'upsert_measurement';

/**
 * Lo único que el emisor pide al cliente de Supabase: una función por RPC, con los argumentos tal como los generó la base
 * (`database.types.ts`: un cambio de la RPC rompe aquí al compilar) y una señal para abortar. Así se prueba con uno de mentira y
 * `core/offline` no depende de cómo se obtiene el cliente real (`supabaseRpcClient` de `runtime.ts`).
 */
export type RpcClient = {
  readonly [Name in SyncRpcName]: (args: Functions[Name]['Args'], signal: AbortSignal) => Reply;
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
    }
  };
}
