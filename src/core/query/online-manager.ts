import { onlineManager } from '@tanstack/react-query';

import { logger } from '@/core/logging';

/** Lo único que se necesita saber de la red: ¿hay conexión? (`undefined`: el sistema no lo sabe). */
export type NetworkSnapshot = { readonly isConnected?: boolean | undefined };

/** De dónde sale el estado de la red. En la app es `expo-network` (`network.ts`); en las pruebas, una fuente de mentira. */
export type NetworkSource = {
  readonly getState: () => Promise<NetworkSnapshot>;
  readonly subscribe: (listener: (state: NetworkSnapshot) => void) => () => void;
};

/**
 * Conecta el `onlineManager` de TanStack Query con el estado de la red del dispositivo. Sin esto, en React Native TanStack
 * cree que siempre hay conexión (solo escucha los eventos `online`/`offline` del navegador, que no existen aquí) y una consulta
 * sin red falla sin esperar a la red.
 *
 * Con red, `isConnected` es `true` o `undefined` (no se sabe): solo `false` declara «sin red». No se usa
 * `isInternetReachable`: en Android es `false` en redes que el sistema no ha validado (un portal cautivo, una VPN lenta)
 * aunque nuestro servidor sí responda, y eso pausaría toda la app. Que haya conexión no garantiza que el servidor conteste: eso
 * lo cubren los reintentos y los errores `network`.
 *
 * TanStack suelta y vuelve a pedir el listener cuando se queda sin suscriptores, y mientras tanto se pierden eventos: por eso
 * cada montaje lee otra vez el estado del sistema. El evento que llegue antes de esa lectura gana a la lectura (es más nuevo).
 */
export function connectOnlineManager(source: NetworkSource): void {
  onlineManager.setEventListener((setOnline) => {
    let active = true;
    let sawEvent = false;

    const apply = (state: NetworkSnapshot) => {
      setOnline(state.isConnected !== false);
    };

    // Nada de esto puede lanzar: TanStack vuelve a ejecutar este listener al re-suscribirse, dentro de un efecto de React. Sin la
    // red del sistema se sigue en línea (el primer intento de cada consulta lo comprueba de verdad) y se avisa.
    let unsubscribe: () => void = () => undefined;
    try {
      unsubscribe = source.subscribe((state) => {
        if (active) {
          sawEvent = true;
          apply(state);
        }
      });
    } catch (error) {
      logger.warn('network.subscribe_failed', error);
    }

    void (async () => {
      try {
        const state = await source.getState();
        if (active && !sawEvent) {
          apply(state);
        }
      } catch (error) {
        logger.warn('network.state_read_failed', error);
      }
    })();

    return () => {
      active = false;
      unsubscribe();
    };
  });
}
