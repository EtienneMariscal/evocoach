import type { NewOutboxEntry, OutboxEntry } from './domain';
import type { ApplyResult, OutboxRepository } from './outbox-repository';
import {
  createSyncEngine,
  type OutboxSender,
  type SessionRefresher,
  type SyncEngine,
  type SyncRunSummary,
} from './sync-engine';
import { startSyncTriggers, type SyncTriggerSources } from './sync-triggers';

export type SyncSessionDeps = {
  readonly userId: string;
  /** Abre la outbox del usuario (en la app, `openOutbox` de `native.ts`). */
  readonly openOutbox: (
    userId: string,
  ) => Promise<{ repository: OutboxRepository; recreated: boolean }>;
  /** La cierra (`closeOutbox` de `native.ts`): conserva la base y su clave. */
  readonly closeOutbox: (userId: string) => Promise<void>;
  /** Envía una fila (T6.6 lo reparte por `entity` y `op`). */
  readonly send: OutboxSender;
  readonly refreshSession: SessionRefresher;
  readonly sources: SyncTriggerSources;
  readonly now?: (() => number) | undefined;
  readonly random?: (() => number) | undefined;
  readonly sendTimeoutMs?: number | undefined;
};

/** La sincronización de UNA cuenta, en marcha: su outbox abierta, su motor y sus disparadores. */
export type SyncSession = {
  readonly userId: string;
  /** `true` si hubo que empezar una base nueva y se perdió lo que no se había sincronizado: la interfaz debe avisar (T6.10). */
  readonly recreated: boolean;
  /** Para leer la cola (la pantalla de pendientes, T6.9: listar, reintentar, descartar). Nunca para enviar: eso es del motor. */
  readonly repository: OutboxRepository;
  readonly engine: SyncEngine;
  /** Encola una escritura del cliente y la manda ya (si no hay red, queda esperando). Lanza si no se pudo guardar. */
  enqueue(input: NewOutboxEntry): Promise<OutboxEntry>;
  /**
   * La persona reintenta una escritura que el servidor rechazó para siempre (`failed`, T6.9): vuelve a la cola como nueva (0
   * intentos, sin error) y se manda enviar. Da lo que dice el dominio: `invalid` si la fila no estaba en `failed`, `missing` si ya
   * no existe.
   */
  retry(id: string): Promise<ApplyResult>;
  /**
   * La persona descarta una escritura (`failed` o `pending`, T6.9): se borra y NO llegará al servidor. Una `sending` no se puede
   * descartar (`invalid`): ya va de camino y su resultado manda.
   */
  discard(id: string): Promise<ApplyResult>;
  syncNow(): Promise<SyncRunSummary>;
  /** Deja de escuchar, para el motor (interrumpe el envío en curso) y cierra la outbox. Se puede llamar más de una vez. */
  stop(): Promise<void>;
};

const sessions = new Map<string, Promise<SyncSession>>();
const closing = new Map<string, Promise<void>>();

async function create(deps: SyncSessionDeps): Promise<SyncSession> {
  const { userId } = deps;
  const clock = deps.now ?? ((): number => Date.now());
  const { repository, recreated } = await deps.openOutbox(userId);
  const engine = createSyncEngine({
    repository,
    send: deps.send,
    refreshSession: deps.refreshSession,
    now: deps.now,
    random: deps.random,
    sendTimeoutMs: deps.sendTimeoutMs,
  });
  const triggers = startSyncTriggers(engine, deps.sources, { now: deps.now, userId });

  let stopping: Promise<void> | null = null;
  const stop = (): Promise<void> => {
    if (stopping === null) {
      stopping = (async () => {
        try {
          triggers.stop();
          await engine.stop();
          await deps.closeOutbox(userId);
        } finally {
          // Antes de dar el cierre por terminado: quien espera para abrir de nuevo no debe encontrar esta sesión ya parada.
          sessions.delete(userId);
        }
      })();
      // Solo en la primera llamada: una segunda, cuando la cuenta ya tenga otra sesión, no debe frenar su arranque.
      const closed = stopping.then(
        () => undefined,
        () => undefined,
      );
      closing.set(userId, closed);
      void closed.then(() => {
        if (closing.get(userId) === closed) {
          closing.delete(userId);
        }
      });
    }
    return stopping;
  };

  return {
    userId,
    recreated,
    repository,
    engine,
    enqueue: async (input) => {
      const entry = await repository.enqueue(input, clock());
      triggers.afterEnqueue();
      return entry;
    },
    retry: async (id) => {
      const result = await repository.apply(
        id,
        { type: 'retry' },
        { now: clock(), random: deps.random },
      );
      if (result.kind === 'updated') {
        triggers.afterEnqueue();
      }
      return result;
    },
    discard: (id) =>
      repository.apply(id, { type: 'discard' }, { now: clock(), random: deps.random }),
    syncNow: triggers.syncNow,
    stop,
  };
}

/**
 * Arranca la sincronización de `userId` (T6.4). Hay UN solo motor por cuenta (el motor devuelve a la cola lo que quedó
 * `sending` al empezar cada tanda, y eso solo es seguro con un único procesador): arrancar otra vez la misma cuenta devuelve la
 * sesión que ya corre. Si esa cuenta se está cerrando, espera a que acabe y abre una nueva (la base y su clave no se pueden
 * abrir a la vez que se cierran). Si falla al abrir la outbox, no deja nada registrado y la siguiente llamada vuelve a probar.
 */
export async function startSyncSession(deps: SyncSessionDeps): Promise<SyncSession> {
  await closing.get(deps.userId);
  const existing = sessions.get(deps.userId);
  if (existing !== undefined) {
    return existing;
  }
  const starting = create(deps);
  sessions.set(deps.userId, starting);
  try {
    return await starting;
  } catch (error) {
    if (sessions.get(deps.userId) === starting) {
      sessions.delete(deps.userId);
    }
    throw error;
  }
}
