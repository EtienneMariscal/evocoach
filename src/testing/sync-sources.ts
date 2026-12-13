import type { SyncTriggerSources } from '@/core/offline';

/**
 * Unas fuentes de avisos de mentira para el motor de sincronización: quien prueba dispara a mano la red y el primer plano, y
 * mira cuántas veces se dejó de escuchar cada una.
 */
export function createFakeTriggerSources(): {
  sources: SyncTriggerSources;
  online: (value: boolean) => void;
  foreground: () => void;
  /** La autenticación da una sesión válida (inicio de sesión o token renovado) a esta cuenta. */
  renewed: (userId: string) => void;
  unsubscribed: { connectivity: number; foreground: number; renewed: number };
} {
  let connectivityListener: ((online: boolean) => void) | undefined;
  let foregroundListener: (() => void) | undefined;
  let renewedListener: ((userId: string) => void) | undefined;
  const unsubscribed = { connectivity: 0, foreground: 0, renewed: 0 };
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
      subscribeSessionRenewed: (listener) => {
        renewedListener = listener;
        return () => {
          unsubscribed.renewed += 1;
        };
      },
    },
    online: (value) => connectivityListener?.(value),
    foreground: () => foregroundListener?.(),
    renewed: (userId) => renewedListener?.(userId),
    unsubscribed,
  };
}
