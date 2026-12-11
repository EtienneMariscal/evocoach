import { addNetworkStateListener } from 'expo-network';
import { AppState } from 'react-native';

import { getSupabase } from '@/core/supabase';
import type { Database } from '@/core/supabase/database.types';

import { closeOutbox, openOutbox } from './native';
import { createRpcSender, type RpcClient } from './rpc-sender';
import { createSessionRefresher } from './session-refresher';
import type { OutboxSender, SessionRefresher } from './sync-engine';
import { startSyncSession, type SyncSession } from './sync-session';
import type { SyncTriggerSources } from './sync-triggers';

type Functions = Database['public']['Functions'];

type AppStateLike = Pick<typeof AppState, 'addEventListener'>;

/**
 * Los avisos reales que despiertan al motor: la red según `expo-network` (módulo nativo, como en `core/query/network.ts`) y el
 * estado de la app (`AppState`). Con red, `isConnected` es `true` o `undefined` (no se sabe): solo `false` declara «sin red», igual
 * que en el `onlineManager` de las consultas.
 */
export function createRuntimeTriggerSources(appState: AppStateLike = AppState): SyncTriggerSources {
  return {
    subscribeConnectivity: (listener) => {
      const subscription = addNetworkStateListener((state) => {
        listener(state.isConnected !== false);
      });
      return () => {
        subscription.remove();
      };
    },
    subscribeForeground: (listener) => {
      const subscription = appState.addEventListener('change', (status) => {
        if (status === 'active') {
          listener();
        }
      });
      return () => {
        subscription.remove();
      };
    },
  };
}

/**
 * La sincronización de `userId` con la outbox cifrada del dispositivo y los avisos reales: lo que monta la app (T6.6) cuando hay
 * un cliente con sesión. Va en su propio fichero, y no en `index.ts`, para que quien solo necesita el dominio o el motor no cargue
 * módulos nativos. Ver `startSyncSession` (un solo motor por cuenta).
 */
export function startRuntimeSyncSession(
  userId: string,
  deps: { readonly send: OutboxSender; readonly refreshSession: SessionRefresher },
): Promise<SyncSession> {
  return startSyncSession({
    userId,
    openOutbox,
    closeOutbox,
    send: deps.send,
    refreshSession: deps.refreshSession,
    sources: createRuntimeTriggerSources(),
  });
}

/** El cliente de Supabase que usa el emisor: cada RPC de sincronización con los tipos de la base y la señal de aborto. */
export const supabaseRpcClient: RpcClient = {
  upsert_meal_completion: (args, signal) =>
    getSupabase().rpc('upsert_meal_completion', args).abortSignal(signal),
  delete_meal_completion: (args, signal) =>
    getSupabase().rpc('delete_meal_completion', args).abortSignal(signal),
  upsert_measurement: (args, signal) =>
    getSupabase().rpc('upsert_measurement', args).abortSignal(signal),
  // El generador de tipos no marca nulos los argumentos de una función, pero la base sí admite `null` en las dos horas (un entreno
  // en curso no ha terminado): el cuerpo JSON lleva `null` tal cual.
  upsert_workout_log: (args, signal) =>
    getSupabase()
      .rpc('upsert_workout_log', args as Functions['upsert_workout_log']['Args'])
      .abortSignal(signal),
  upsert_set_logs: (args, signal) => getSupabase().rpc('upsert_set_logs', args).abortSignal(signal),
  delete_set_log: (args, signal) => getSupabase().rpc('delete_set_log', args).abortSignal(signal),
  // No es una RPC: descartar un entreno EN CURSO es un DELETE directo bajo RLS (sus series se van en cascada). Un entreno que ya no
  // está (o ya terminado) no toca ninguna fila y no es un error: reenviarlo es inocuo.
  delete_workout_log: (args, signal) =>
    getSupabase()
      .from('workout_logs')
      .delete()
      .eq('id', args.p_id)
      .eq('status', 'in_progress')
      .abortSignal(signal),
};

/**
 * La sincronización de la cuenta `userId` tal como la monta la app (T6.6): outbox cifrada del dispositivo, avisos reales, el `send`
 * que reparte cada fila a su RPC y la renovación de la sesión de Supabase. Ver `startRuntimeSyncSession`.
 */
export function startAppSyncSession(userId: string): Promise<SyncSession> {
  return startRuntimeSyncSession(userId, {
    send: createRpcSender(supabaseRpcClient),
    refreshSession: createSessionRefresher({
      refreshSession: () => getSupabase().auth.refreshSession(),
    }),
  });
}

// La caché de consultas persistida (T6.7): se re-exporta desde aquí para que las pantallas y las pruebas tengan UN solo módulo nativo
// que sustituir (`@/core/offline/runtime`, ver `src/testing/jest-setup.ts`).
export { deleteQueryCacheStore, openQueryCacheStore } from './native';
