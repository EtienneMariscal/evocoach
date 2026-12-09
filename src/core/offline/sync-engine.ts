import { AppError, mapSupabaseError } from '@/core/errors';
import { logger } from '@/core/logging';

import {
  backoffDelayMs,
  classifyFailure,
  isGlobalFailure,
  nextDueAt,
  selectNext,
  type OutboxEntry,
} from './domain';
import type { ApplyResult, OutboxRepository } from './outbox-repository';

/** Lo que un envío puede tardar antes de darlo por perdido: una conexión colgada (wifi ↔ datos) no puede parar la cola para siempre. */
export const SEND_TIMEOUT_MS = 30_000;

/** Lo que el motor da a quien envía: la señal se aborta si el envío tarda demasiado o el motor se para. */
export type SendContext = { readonly signal: AbortSignal };

/**
 * Envía UNA fila al servidor (T6.6 la reparte por `entity` y `op`). Lanza si falla: un `AppError` o lo que lance Supabase, que el
 * motor traduce con `mapSupabaseError`. Reenviar la misma fila ha de ser seguro (el servidor hace un upsert por el UUID del
 * registro): el motor puede repetir un envío cuyo resultado no llegó a conocer.
 */
export type OutboxSender = (entry: OutboxEntry, context: SendContext) => Promise<void>;

/**
 * Qué pasó al intentar renovar la sesión tras un 401:
 *   renewed  hay sesión válida otra vez: se reenvía
 *   expired  la renovación se rechazó (sesión revocada o caducada del todo): hay que iniciar sesión
 *   offline  no se pudo ni preguntar (sin red): no es culpa de la sesión, se reintenta más tarde
 */
export type SessionRefresh = 'renewed' | 'expired' | 'offline';
export type SessionRefresher = () => Promise<SessionRefresh>;

/**
 *   idle     nada que enviar ahora (puede haber filas esperando su turno)
 *   syncing  enviando
 *   held     sin red o con el límite de peticiones alcanzado: esperando para volver a probar
 *   paused   la sesión no vale: la cola espera a que la persona inicie sesión (`resume`)
 */
export type SyncPhase = 'idle' | 'syncing' | 'held' | 'paused';
export type SyncState = { readonly phase: SyncPhase };

/** Cómo acabó una tanda de envíos. `stopped` es que se llamó a `stop`; `error`, un fallo del almacenamiento local. */
export type SyncOutcome = 'idle' | 'held' | 'paused' | 'stopped' | 'error';

export type SyncRunSummary = {
  readonly outcome: SyncOutcome;
  /** Filas que salieron de la cola porque el servidor las aceptó (o ya las tenía). */
  readonly sent: number;
  /** Filas que fallaron de forma pasajera y esperan para reintentarse. */
  readonly retried: number;
  /** Filas que pasaron a definitivas (`failed`). */
  readonly failed: number;
};

export type SyncEngine = {
  /** Envía lo que toque. Un solo envío a la vez: si ya hay una tanda en marcha, se une a ella (y mira de nuevo al acabar). */
  run(): Promise<SyncRunSummary>;
  /** Red recuperada o «Sincronizar ahora»: quita la espera por falta de red, adelanta las filas que esperan y envía. */
  wake(): Promise<SyncRunSummary>;
  /** Tras volver a iniciar sesión: quita la pausa por sesión y sincroniza como `wake`. */
  resume(): Promise<SyncRunSummary>;
  getState(): SyncState;
  /** Avisa cada vez que cambia la fase. Devuelve la función que deja de avisar. */
  subscribe(listener: (state: SyncState) => void): () => void;
  /** Para el motor: quita el temporizador, interrumpe el envío en curso (la fila vuelve a la cola) y espera a que acabe. */
  stop(): Promise<void>;
};

export type SyncEngineDeps = {
  readonly repository: OutboxRepository;
  readonly send: OutboxSender;
  readonly refreshSession: SessionRefresher;
  /** El reloj, en milisegundos Unix (por defecto `Date.now`). */
  readonly now?: (() => number) | undefined;
  /** El azar del «jitter» (por defecto `Math.random`). */
  readonly random?: (() => number) | undefined;
  readonly sendTimeoutMs?: number | undefined;
};

type Counts = { sent: number; retried: number; failed: number };

type SendResult =
  | { readonly kind: 'sent' }
  | { readonly kind: 'failed'; readonly failure: AppError }
  | { readonly kind: 'interrupted' };

const EMPTY_COUNTS: Counts = { sent: 0, retried: 0, failed: 0 };

/**
 * El motor de sincronización de la outbox (T6.3, ADR 0002). Coge de la cola la siguiente fila que toca (`selectNext`: orden por
 * entidad, una sola a la vez), la envía y deja que el dominio decida qué le pasa (`transition`: se borra, espera con
 * «backoff» o queda definitiva). Una fila rechazada para siempre no frena a las demás; solo a las posteriores de SU clave.
 *
 *   - Sin red o con el límite de peticiones (`isGlobalFailure`): se corta la tanda (probar las demás solo gastaría intentos) y se
 *     espera con una espera global creciente hasta el siguiente sondeo; `wake` la quita.
 *   - Sesión caducada (`auth`): se renueva y se reenvía sin gastar intento. Si no se puede renovar, o la sesión nueva tampoco
 *     vale, la cola se PAUSA hasta `resume` (las filas se conservan siempre).
 *   - Un envío que no acaba en `sendTimeoutMs` cuenta como fallo de red.
 *
 * Al empezar cada tanda las filas que quedaron `sending` (la app se cerró enviándolas, o no se pudo guardar su resultado) vuelven
 * a la cola, y las definitivas de más de 30 días se borran. Eso exige que haya UN solo motor por cuenta.
 */
export function createSyncEngine(deps: SyncEngineDeps): SyncEngine {
  const { repository, send, refreshSession } = deps;
  const clock = deps.now ?? ((): number => Date.now());
  const random = deps.random ?? ((): number => Math.random());
  const sendTimeoutMs = deps.sendTimeoutMs ?? SEND_TIMEOUT_MS;

  let state: SyncState = { phase: 'idle' };
  const listeners = new Set<(state: SyncState) => void>();
  let current: Promise<SyncRunSummary> | null = null;
  let rerun = false;
  let stopped = false;
  let sessionPaused = false;
  let holdUntil = 0;
  let holdStreak = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let inflight: AbortController | null = null;

  const ctx = (): { now: number; random: () => number } => ({ now: clock(), random });
  const summary = (outcome: SyncOutcome, counts: Counts = EMPTY_COUNTS): SyncRunSummary => ({
    outcome,
    ...counts,
  });

  function setPhase(phase: SyncPhase): void {
    if (state.phase === phase) {
      return;
    }
    state = { phase };
    for (const listener of listeners) {
      try {
        listener(state);
      } catch {
        // Un oyente roto (la interfaz) no puede parar la cola ni a los demás oyentes.
      }
    }
  }

  function settlePhase(): void {
    if (stopped) {
      setPhase('idle');
    } else if (sessionPaused) {
      setPhase('paused');
    } else {
      setPhase(clock() < holdUntil ? 'held' : 'idle');
    }
  }

  function clearTimer(): void {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  }

  /** Despierta al motor en `at`. Un solo temporizador: el nuevo sustituye al anterior. */
  function schedule(at: number | null): void {
    clearTimer();
    if (at === null || stopped) {
      return;
    }
    timer = setTimeout(
      () => {
        timer = null;
        void run();
      },
      Math.max(0, at - clock()),
    );
  }

  /** Espera global creciente (2 s, 4 s… con tope de 5 min y «jitter») hasta volver a probar, sin red o con el límite alcanzado. */
  function hold(): void {
    holdStreak += 1;
    holdUntil = clock() + backoffDelayMs(holdStreak, random);
    schedule(holdUntil);
  }

  function pauseForSession(reason: string): void {
    sessionPaused = true;
    clearTimer();
    logger.warn('sync.paused', undefined, { reason });
  }

  async function renewSession(): Promise<SessionRefresh> {
    try {
      return await refreshSession();
    } catch (error) {
      // No se sabe por qué falló: no se pide iniciar sesión por un fallo que puede ser de red. Se espera y se vuelve a probar.
      logger.warn('sync.refresh_failed', error);
      return 'offline';
    }
  }

  /** Envía una fila con tope de tiempo. Nunca lanza. */
  async function attempt(entry: OutboxEntry): Promise<SendResult> {
    const controller = new AbortController();
    inflight = controller;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      await new Promise<void>((resolve, reject) => {
        timeout = setTimeout(() => {
          // Primero el rechazo: `abort` también rechaza (más abajo) y el que llega antes es el que cuenta.
          reject(new AppError('network', { source: 'network', name: 'SendTimeout' }));
          controller.abort();
        }, sendTimeoutMs);
        // Parar el motor no espera a un envío que ignora la señal: el resultado de ese envío ya no importa (reenviar es seguro).
        controller.signal.addEventListener('abort', () => {
          reject(new Error('aborted'));
        });
        // Si `send` lanza al instante (no es `async`), la excepción del ejecutor rechaza la promesa: también es un fallo de la fila.
        send(entry, { signal: controller.signal }).then(resolve, reject);
      });
      return { kind: 'sent' };
    } catch (error) {
      // Parado a mitad de un envío (se aborta la señal): no es un fallo de la fila, se queda como estaba.
      return stopped
        ? { kind: 'interrupted' }
        : { kind: 'failed', failure: mapSupabaseError(error) };
    } finally {
      clearTimeout(timeout);
      inflight = null;
    }
  }

  function tally(applied: ApplyResult, counts: Counts): void {
    if (applied.kind === 'removed') {
      counts.sent += 1;
    } else if (applied.kind === 'updated') {
      counts[applied.entry.status === 'failed' ? 'failed' : 'retried'] += 1;
    }
  }

  /** Una tanda: envía filas hasta que no quede ninguna que toque, la red o la sesión lo impidan, o se pare el motor. */
  async function drain(): Promise<SyncRunSummary> {
    const counts: Counts = { ...EMPTY_COUNTS };
    if (stopped) {
      return summary('stopped');
    }
    if (sessionPaused) {
      return summary('paused');
    }
    if (clock() < holdUntil) {
      // Un temporizador puede saltar un instante ANTES de tiempo para el reloj (no miden igual): sin volver a armarlo, la cola se
      // quedaría parada hasta el siguiente disparador. Si ya estaba armado para `holdUntil`, esto no cambia nada.
      schedule(holdUntil);
      return summary('held');
    }
    /** Un hecho que el dominio no admite en el estado de la fila es un fallo del motor: se corta la tanda en vez de dar vueltas. */
    const rejected = (applied: ApplyResult): boolean => {
      if (applied.kind !== 'invalid') {
        return false;
      }
      logger.error('sync.apply_rejected', undefined, { reason: applied.reason });
      return true;
    };
    try {
      await repository.recoverInterrupted(ctx());
      await repository.purgeExpired(clock());
      // Cuántas veces se ha renovado la sesión sin que nada saliera bien: dos 401 seguidos con una renovación en medio dicen que
      // renovar no basta y hay que pedir iniciar sesión (si no, se repetiría para siempre sin gastar intentos).
      let renewedWithoutProgress = false;
      for (;;) {
        if (stopped) {
          return summary('stopped', counts);
        }
        const now = clock();
        const entries = await repository.list();
        const next = selectNext(entries, now);
        if (next === null) {
          schedule(nextDueAt(entries, now));
          return summary('idle', counts);
        }
        const claimed = await repository.apply(next.id, { type: 'claim' }, { now, random });
        if (claimed.kind !== 'updated') {
          if (rejected(claimed)) {
            return summary('error', counts);
          }
          continue; // La descartó la persona (o se vació la cola) entre mirar y cogerla.
        }

        setPhase('syncing');
        const result = await attempt(claimed.entry);
        if (result.kind === 'interrupted') {
          await repository.apply(next.id, { type: 'recover' }, ctx());
          return summary('stopped', counts);
        }
        if (result.kind === 'sent') {
          const applied = await repository.apply(next.id, { type: 'succeed' }, ctx());
          if (rejected(applied)) {
            return summary('error', counts);
          }
          tally(applied, counts);
          renewedWithoutProgress = false;
          holdStreak = 0;
          continue;
        }

        const { failure } = result;
        const failureClass = classifyFailure(failure);
        const applied = await repository.apply(next.id, { type: 'fail', failure }, ctx());
        if (rejected(applied)) {
          return summary('error', counts);
        }
        if (failureClass === 'duplicate') {
          holdStreak = 0; // El servidor contestó y la tenía: es un éxito.
        } else {
          logger.warn('sync.send_failed', failure, {
            attempt: applied.kind === 'updated' ? applied.entry.attempts : undefined,
          });
        }

        if (failureClass === 'auth') {
          if (renewedWithoutProgress) {
            pauseForSession('session_rejected');
            return summary('paused', counts);
          }
          const renewal = await renewSession();
          if (renewal === 'expired') {
            pauseForSession('session_expired');
            return summary('paused', counts);
          }
          if (renewal === 'offline') {
            hold();
            return summary('held', counts);
          }
          renewedWithoutProgress = true;
          continue;
        }

        // El servidor contestó algo que no es «sesión no válida»: renovarla no hace falta.
        renewedWithoutProgress = false;
        tally(applied, counts);
        if (isGlobalFailure(failure)) {
          hold();
          return summary('held', counts);
        }
      }
    } catch (error) {
      // Un fallo del almacenamiento local: se avisa y se acaba la tanda. Las filas `sending` vuelven a la cola en la siguiente.
      logger.error('sync.run_failed', error);
      return summary('error', counts);
    }
  }

  function run(): Promise<SyncRunSummary> {
    if (current !== null) {
      rerun = true;
      return current;
    }
    // Un envío que otro disparador pidió mientras corría esta tanda se mira al acabar (`rerun`). La comprobación y `current = null`
    // van seguidas, sin `await` en medio, así que no se puede colar una petición entre las dos; y `current` ya está asignado
    // cuando acaba el primer `await` de `loop`.
    async function loop(): Promise<SyncRunSummary> {
      try {
        let total = await drain();
        while (rerun) {
          rerun = false;
          const next = await drain();
          total = {
            outcome: next.outcome,
            sent: total.sent + next.sent,
            retried: total.retried + next.retried,
            failed: total.failed + next.failed,
          };
        }
        if (total.sent + total.retried + total.failed > 0) {
          logger.info('sync.run_finished', { count: total.sent });
        }
        return total;
      } finally {
        current = null;
        settlePhase();
      }
    }
    current = loop();
    return current;
  }

  async function wake(): Promise<SyncRunSummary> {
    if (stopped) {
      return summary('stopped');
    }
    holdUntil = 0;
    holdStreak = 0;
    clearTimer();
    try {
      await repository.wakeAll(ctx());
    } catch (error) {
      logger.error('sync.wake_failed', error);
      return summary('error');
    }
    return run();
  }

  return {
    run,
    wake,
    resume: () => {
      sessionPaused = false;
      return wake();
    },
    getState: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    stop: async () => {
      stopped = true;
      clearTimer();
      inflight?.abort();
      if (current !== null) {
        await current;
      }
      setPhase('idle');
    },
  };
}
