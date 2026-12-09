import type { SyncTriggerSources } from '@/core/offline';

/**
 * Unas fuentes de avisos de mentira para el motor de sincronización: quien prueba dispara a mano la red y el primer plano, y
 * mira cuántas veces se dejó de escuchar cada una.
 */
export function createFakeTriggerSources(): {
  sources: SyncTriggerSources;
  online: (value: boolean) => void;
  foreground: () => void;
  unsubscribed: { connectivity: number; foreground: number };
} {
  let connectivityListener: ((online: boolean) => void) | undefined;
  let foregroundListener: (() => void) | undefined;
  const unsubscribed = { connectivity: 0, foreground: 0 };
  return {
    sources: {
      subscribeConnectivity: (listener) => {
        connectivityListener = listener;
        return () => {
          unsubscribed.connectivity += 1;
        };
      },
      subscribeForeground: (listener) => {
        foregroundListener = listener;
        return () => {
          unsubscribed.foreground += 1;
        };
      },
    },
    online: (value) => connectivityListener?.(value),
    foreground: () => foregroundListener?.(),
    unsubscribed,
  };
}
