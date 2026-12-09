import { addNetworkStateListener } from 'expo-network';
import { AppState } from 'react-native';

import { closeOutbox, openOutbox } from './native';
import type { OutboxSender, SessionRefresher } from './sync-engine';
import { startSyncSession, type SyncSession } from './sync-session';
import type { SyncTriggerSources } from './sync-triggers';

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
