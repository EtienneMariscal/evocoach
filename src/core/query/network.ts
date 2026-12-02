import { onlineManager } from '@tanstack/react-query';
import { addNetworkStateListener, getNetworkStateAsync } from 'expo-network';

import { connectOnlineManager, type NetworkSource } from './online-manager';

/** El estado de la red según `expo-network` (módulo nativo; sin config plugin: los permisos de red los añade solo). */
const expoNetworkSource: NetworkSource = {
  getState: () => getNetworkStateAsync(),
  subscribe: (listener) => {
    const subscription = addNetworkStateListener(listener);
    return () => {
      subscription.remove();
    };
  },
};

let started = false;

/**
 * Conecta el `onlineManager` con la red del dispositivo. Una vez, antes del primer render (`_layout.tsx`); llamarla otra vez
 * no hace nada. Va en su propio fichero, y no en `index.ts`, para que quien solo necesita el cliente no cargue el módulo nativo.
 */
export function startOnlineManager(): void {
  if (started) {
    return;
  }
  started = true;
  connectOnlineManager(expoNetworkSource);
}

/** Solo para pruebas: desconecta y permite volver a llamar a `startOnlineManager`. */
export function resetOnlineManagerForTests(): void {
  started = false;
  onlineManager.setEventListener(() => () => undefined);
}
