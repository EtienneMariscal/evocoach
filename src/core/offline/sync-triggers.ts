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
  /**
   * Cada vez que la autenticación da una sesión válida a alguien (inicio de sesión o token renovado, T6.10): el listener recibe el
   * id de la cuenta. Opcional: sin esta fuente, una cola pausada por sesión caducada solo se reanuda con «Sincronizar ahora».
   */
  readonly subscribeSessionRenewed?:
    ((listener: (userId: string) => void) => () => void) | undefined;
};

export type SyncTriggersOptions = {
  /** El reloj, en milisegundos (por defecto `Date.now`). */
  readonly now?: (() => number) | undefined;
  readonly foregroundMinIntervalMs?: number | undefined;
  /** La cuenta de la sesión: una renovación de OTRA cuenta no reanuda esta cola. Sin ella, vale cualquiera. */
  readonly userId?: string | undefined;
};

export type SyncTriggers = {
  /** Tras encolar una escritura: se envía ya (respeta la espera de un fallo anterior). No espera al resultado. */
  afterEnqueue(): void;
  /**
   * El botón «Sincronizar ahora»: quita la pausa por sesión (si la hay), adelanta lo que espera y envía. Da cómo acabó. Si la
   * sesión sigue sin valer, el primer envío lo comprueba y la cola vuelve a pausarse.
   */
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
 *   manual         `syncNow()` (`resume`: además de `wake`, quita la pausa por sesión)
 *   sesión nueva   la autenticación da una sesión válida a ESTA cuenta (`resume`, T6.10): una cola pausada por sesión caducada sale
 *                  sola en cuanto la sesión vuelve a valer, sin esperar a que la persona pulse nada
 * Que se pierda la conexión no hace nada: el primer envío que falle lo detecta y el motor espera solo. Ningún aviso lanza ni
 * deja una promesa sin atender; si una fuente no se puede escuchar (módulo nativo ausente), se avisa y las demás siguen.
 */
export function startSyncTriggers(
  engine: Pick<SyncEngine, 'run' | 'wake' | 'resume'>,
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

  // El aviso llega DENTRO de la operación de la autenticación (con su cerrojo): no se espera a nada de Supabase aquí, solo se
  // despierta al motor un instante después (`fire`). Esperar una llamada de Supabase dentro del aviso la dejaría bloqueada.
  const stopRenewed = listen(
    'session',
    () =>
      sources.subscribeSessionRenewed?.((userId) => {
        if (!stopped && (options.userId === undefined || userId === options.userId)) {
          fire(() => engine.resume());
        }
      }) ?? (() => undefined),
  );

  fire(() => engine.wake());

  return {
    afterEnqueue: () => {
      if (!stopped) {
        fire(() => engine.run());
      }
    },
    syncNow: () => engine.resume(),
    stop: () => {
      if (stopped) {
        return;
      }
      stopped = true;
      for (const unsubscribe of [stopConnectivity, stopForeground, stopRenewed]) {
        try {
          unsubscribe();
        } catch (error) {
          logger.warn('sync.trigger_unsubscribe_failed', error);
        }
      }
    },
  };
}
