import { logger } from '@/core/logging';

import type { SyncEngine, SyncRunSummary } from './sync-engine';

/**
 * Entre dos «vuelvo a primer plano» seguidos que despiertan al motor pasan al menos 10 s. `wake` adelanta las filas que esperaban
 * su «backoff»: sin este freno, quien salta entre aplicaciones con una fila rechazada a medias (5xx) la reenviaría en cada salto.
 */
export const FOREGROUND_WAKE_MIN_INTERVAL_MS = 10_000;

/**
 * De dónde salen los avisos que despiertan al motor. En la app son `expo-network` y `AppState` (`runtime.ts`); en las pruebas,
 * fuentes de mentira. Cada una da la función que deja de escuchar.
 */
export type SyncTriggerSources = {
  /** Cada cambio de la conexión: `true` con red, `false` sin ella. */
  readonly subscribeConnectivity: (listener: (online: boolean) => void) => () => void;
  /** Cada vez que la app vuelve a primer plano. */
  readonly subscribeForeground: (listener: () => void) => () => void;
};

export type SyncTriggersOptions = {
  /** El reloj, en milisegundos (por defecto `Date.now`). */
  readonly now?: (() => number) | undefined;
  readonly foregroundMinIntervalMs?: number | undefined;
};

export type SyncTriggers = {
  /** Tras encolar una escritura: se envía ya (respeta la espera de un fallo anterior). No espera al resultado. */
  afterEnqueue(): void;
  /** El botón «Sincronizar ahora»: adelanta lo que espera y envía. Da cómo acabó. */
  syncNow(): Promise<SyncRunSummary>;
  /** Deja de escuchar. No para el motor. */
  stop(): void;
};

/**
 * Los disparadores del motor (T6.4; no hay sincronización en segundo plano en el MVP):
 *   arranque       al empezar se despierta una vez: lo que quedó de la vez anterior sale ya
 *   red            al recuperarse la conexión (`wake`: quita la espera global y adelanta las filas que esperaban)
 *   primer plano   al volver a la app (`wake`, como mucho cada `FOREGROUND_WAKE_MIN_INTERVAL_MS`)
 *   tras encolar   `afterEnqueue()` (`run`)
 *   manual         `syncNow()` (`wake`)
 * Que se pierda la conexión no hace nada: el primer envío que falle lo detecta y el motor espera solo. Ningún aviso lanza ni
 * deja una promesa sin atender; si una fuente no se puede escuchar (módulo nativo ausente), se avisa y las demás siguen.
 */
export function startSyncTriggers(
  engine: Pick<SyncEngine, 'run' | 'wake'>,
  sources: SyncTriggerSources,
  options: SyncTriggersOptions = {},
): SyncTriggers {
  const clock = options.now ?? ((): number => Date.now());
  const minForegroundGap = options.foregroundMinIntervalMs ?? FOREGROUND_WAKE_MIN_INTERVAL_MS;
  let stopped = false;
  let lastForegroundWakeAt: number | null = null;

  const fire = (work: () => Promise<unknown>): void => {
    // `then` y no una llamada directa: si el motor lanzara al instante (no debería), también se atiende.
    Promise.resolve()
      .then(work)
      .catch((error: unknown) => {
        logger.warn('sync.trigger_failed', error);
      });
  };

  const listen = (name: string, subscribe: () => () => void): (() => void) => {
    try {
      return subscribe();
    } catch (error) {
      logger.warn('sync.trigger_subscribe_failed', error, { reason: name });
      return () => undefined;
    }
  };

  const stopConnectivity = listen('connectivity', () =>
    sources.subscribeConnectivity((online) => {
      if (online && !stopped) {
        fire(() => engine.wake());
      }
    }),
  );
  const stopForeground = listen('foreground', () =>
    sources.subscribeForeground(() => {
      if (stopped) {
        return;
      }
      const now = clock();
      if (lastForegroundWakeAt !== null && now - lastForegroundWakeAt < minForegroundGap) {
        return;
      }
      lastForegroundWakeAt = now;
      fire(() => engine.wake());
    }),
  );

  fire(() => engine.wake());

  return {
    afterEnqueue: () => {
      if (!stopped) {
        fire(() => engine.run());
      }
    },
    syncNow: () => engine.wake(),
    stop: () => {
      if (stopped) {
        return;
      }
      stopped = true;
      for (const unsubscribe of [stopConnectivity, stopForeground]) {
        try {
          unsubscribe();
        } catch (error) {
          logger.warn('sync.trigger_unsubscribe_failed', error);
        }
      }
    },
  };
}
