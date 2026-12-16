import { addNetworkStateListener } from 'expo-network';
import { AppState } from 'react-native';

import { getSupabase } from '@/core/supabase';
import type { Database } from '@/core/supabase/database.types';

import { closeOutbox, deleteOutbox, openOutbox } from './native';
import { createRpcSender, type RpcClient } from './rpc-sender';
import { createSessionRefresher } from './session-refresher';
import type { OutboxSender, SessionRefresher } from './sync-engine';
import { startSyncSession, type SyncSession } from './sync-session';
import type { SyncTriggerSources } from './sync-triggers';
import { clearActiveSyncSession, getActiveSyncSession } from './sync-writer';

type Functions = Database['public']['Functions'];

type AppStateLike = Pick<typeof AppState, 'addEventListener'>;

/** Lo único que se pide a la autenticación para saber que hay sesión nueva: sus avisos (`onAuthStateChange` de Supabase). */
export type AuthEvents = {
  onAuthStateChange(listener: (event: string, session: { user: { id: string } } | null) => void): {
    data: { subscription: { unsubscribe(): void } };
  };
};

/** Los eventos de Supabase Auth que dicen «hay una sesión válida»: iniciar sesión y renovar el token. */
const SESSION_VALID_EVENTS: ReadonlySet<string> = new Set(['SIGNED_IN', 'TOKEN_REFRESHED']);

/**
 * Los avisos reales que despiertan al motor: la red según `expo-network` (módulo nativo, como en `core/query/network.ts`), el
 * estado de la app (`AppState`) y la autenticación (T6.10: una sesión nueva o renovada reanuda la cola pausada por sesión caducada).
 * Con red, `isConnected` es `true` o `undefined` (no se sabe): solo `false` declara «sin red», igual que en el `onlineManager` de las
 * consultas.
 */
export function createRuntimeTriggerSources(
  appState: AppStateLike = AppState,
  auth: () => AuthEvents = () => getSupabase().auth,
): SyncTriggerSources {
  return {
    subscribeSessionRenewed: (listener) => {
      const { data } = auth().onAuthStateChange((event, session) => {
        if (session !== null && SESSION_VALID_EVENTS.has(event)) {
          listener(session.user.id);
        }
      });
      return () => {
        data.subscription.unsubscribe();
      };
    },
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
  submit_checkin: (args, signal) => getSupabase().rpc('submit_checkin', args).abortSignal(signal),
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

/**
 * Borra del dispositivo la cola de escrituras de `userId`, con su clave: lo que aún no había llegado al servidor se PIERDE. Es lo que
 * pasa al cerrar sesión cuando la persona elige descartar los pendientes, o cuando no había ninguno (T6.10). Primero para su sesión de
 * sincronización (interrumpe el envío en curso y cierra la base: `expo-sqlite` no borra una base abierta), y solo después borra.
 * Llamarlo con la sesión ya parada, o sin sesión, también vale.
 */
export async function discardLocalQueue(userId: string): Promise<void> {
  const session = getActiveSyncSession(userId);
  if (session !== null) {
    await session.stop();
    clearActiveSyncSession(session);
  }
  await deleteOutbox(userId);
}

// La caché de consultas persistida (T6.7) y el barrido de ficheros huérfanos (T6.10): se re-exportan desde aquí para que las pantallas
// y las pruebas tengan UN solo módulo nativo que sustituir (`@/core/offline/runtime`, ver `src/testing/jest-setup.ts`).
export { deleteQueryCacheStore, openQueryCacheStore, sweepOrphanedLocalData } from './native';
