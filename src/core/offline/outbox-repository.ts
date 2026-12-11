import { logger } from '@/core/logging';

import {
  createEntry,
  expiredFailedIds,
  transition,
  type NewOutboxEntry,
  type OutboxEntry,
  type OutboxEvent,
  type OutboxStatus,
  type TransitionContext,
} from './domain';
import {
  INSERT_OUTBOX_SQL,
  UPDATE_OUTBOX_SQL,
  entryToInsertParams,
  entryToUpdateParams,
  isStorable,
  rowToEntry,
  rowsToCounts,
} from './outbox-row';
import type { SqlDatabase } from './sql-database';

/** Qué pasó al aplicar un hecho a una fila guardada. */
export type ApplyResult =
  | { readonly kind: 'updated'; readonly entry: OutboxEntry }
  | { readonly kind: 'removed' }
  | { readonly kind: 'invalid'; readonly reason: 'wrong_status' | 'not_due' }
  | { readonly kind: 'missing' };

/**
 * La outbox en disco. Todo cambio de estado pasa por `transition` (dominio, T6.1): el repositorio lee la fila, deja que el
 * dominio decida y escribe el resultado, TODO en una transacción; no hay otra forma de cambiar un estado.
 */
export type OutboxRepository = {
  /** Encola una escritura nueva (pendiente y lista para enviarse ya). Lanza si su `id` ya existe o es de otra cuenta. */
  enqueue(input: NewOutboxEntry, now: number): Promise<OutboxEntry>;
  /** Todas las filas, de la más antigua a la más reciente. Las que no cumplen el esquema se descartan (y se registra cuántas). */
  list(): Promise<OutboxEntry[]>;
  get(id: string): Promise<OutboxEntry | null>;
  /** Aplica un hecho a una fila y guarda el resultado. */
  apply(id: string, event: OutboxEvent, ctx: TransitionContext): Promise<ApplyResult>;
  /** Al arrancar: las que se estaban enviando al cerrarse la app vuelven a la cola. Da cuántas. */
  recoverInterrupted(ctx: TransitionContext): Promise<number>;
  /** Red recuperada o «Sincronizar ahora»: las pendientes que esperan pasan a enviarse ya. Da cuántas se adelantaron. */
  wakeAll(ctx: TransitionContext): Promise<number>;
  /** Borra las definitivas que llevan 30 días a la vista. Da cuántas. */
  purgeExpired(now: number): Promise<number>;
  counts(): Promise<Record<OutboxStatus, number>>;
  /**
   * Avisa cada vez que la cola CAMBIA (se encola una fila, una cambia de estado o se borra, `clear`), ya con el cambio guardado.
   * Es lo que mantiene al día la insignia y la pantalla de pendientes (T6.9). Un aviso no trae datos: quien lo recibe vuelve a
   * leer. Un oyente que lanza se registra y no frena a los demás. Devuelve la función que deja de avisar.
   */
  subscribe(listener: () => void): () => void;
  /** Vacía la cola (cerrar sesión descartando lo pendiente). */
  clear(): Promise<void>;
  /** Cierra la base cuando acaben las operaciones en curso. */
  close(): Promise<void>;
};

const SELECT_ALL_SQL = 'select * from outbox order by created_at, id';

/**
 * Crea el repositorio de la outbox de `userId` sobre su base. Serializa TODAS sus operaciones (lecturas incluidas): comparten
 * una conexión, y una lectura lanzada en medio de una transacción vería lo que aún no se ha confirmado.
 */
export function createOutboxRepository(db: SqlDatabase, userId: string): OutboxRepository {
  let tail: Promise<unknown> = Promise.resolve();
  function serial<Result>(work: () => Promise<Result>): Promise<Result> {
    const run = tail.then(work);
    tail = run.catch(() => undefined);
    return run;
  }

  let reportedInvalid = 0;

  const listeners = new Set<() => void>();
  /** Se llama TRAS confirmar el cambio (la transacción ya está cerrada): quien relee ve la cola nueva. */
  function notify(): void {
    for (const listener of listeners) {
      try {
        listener();
      } catch (error) {
        logger.warn('outbox.listener_failed', error);
      }
    }
  }

  async function readAll(): Promise<OutboxEntry[]> {
    const rows = await db.all(SELECT_ALL_SQL);
    const entries = rows.flatMap((row) => {
      const entry = rowToEntry(row);
      return entry === null ? [] : [entry];
    });
    // Se avisa cuando CAMBIA cuántas hay, no en cada lectura: el motor lee la cola en cada vuelta y una fila que nunca se
    // arregla llenaría el registro.
    const invalid = rows.length - entries.length;
    if (invalid !== reportedInvalid) {
      reportedInvalid = invalid;
      if (invalid > 0) {
        logger.warn('outbox.rows_invalid', undefined, { count: invalid });
      }
    }
    return entries;
  }

  async function readOne(id: string): Promise<OutboxEntry | null> {
    const rows = await db.all('select * from outbox where id = ?', [id]);
    return rowToEntry(rows[0]);
  }

  /** Aplica el hecho a una fila ya leída y escribe el resultado. Dentro de una transacción. */
  async function applyTo(
    entry: OutboxEntry,
    event: OutboxEvent,
    ctx: TransitionContext,
  ): Promise<ApplyResult> {
    const result = transition(entry, event, ctx);
    if (result.kind === 'invalid') {
      return result;
    }
    if (result.kind === 'remove') {
      await db.run('delete from outbox where id = ?', [entry.id]);
      return { kind: 'removed' };
    }
    const { changes } = await db.run(UPDATE_OUTBOX_SQL, entryToUpdateParams(result.entry));
    if (changes !== 1) {
      throw new Error('outbox: the row disappeared while it was being updated');
    }
    return { kind: 'updated', entry: result.entry };
  }

  /**
   * Aplica `event` a las filas que cumplan `isAffected`, en una sola transacción, y da cuántas cambió. Qué filas valen para el
   * hecho lo decide el dominio (`transition`): a las que están en otro estado no les hace nada y no cuentan.
   */
  function applyToAll(
    event: OutboxEvent,
    ctx: TransitionContext,
    isAffected: (entry: OutboxEntry) => boolean = () => true,
  ): Promise<number> {
    return serial(async () => {
      const applied = await db.transaction(async () => {
        let count = 0;
        for (const entry of await readAll()) {
          if (!isAffected(entry)) {
            continue;
          }
          const result = await applyTo(entry, event, ctx);
          if (result.kind === 'updated' || result.kind === 'removed') {
            count += 1;
          }
        }
        return count;
      });
      if (applied > 0) {
        notify();
      }
      return applied;
    });
  }

  return {
    enqueue: (input, now) =>
      serial(async () => {
        if (input.userId !== userId) {
          throw new RangeError('outbox: the entry belongs to another account');
        }
        const entry = createEntry(input, now);
        if (!isStorable(entry)) {
          throw new RangeError('outbox: the entry is not valid');
        }
        await db.run(INSERT_OUTBOX_SQL, entryToInsertParams(entry));
        notify();
        return entry;
      }),

    list: () => serial(readAll),

    get: (id) => serial(() => readOne(id)),

    apply: (id, event, ctx) =>
      serial(async () => {
        const result = await db.transaction(async (): Promise<ApplyResult> => {
          const entry = await readOne(id);
          return entry === null ? { kind: 'missing' } : applyTo(entry, event, ctx);
        });
        if (result.kind === 'updated' || result.kind === 'removed') {
          notify();
        }
        return result;
      }),

    recoverInterrupted: (ctx) => applyToAll({ type: 'recover' }, ctx),

    wakeAll: (ctx) => applyToAll({ type: 'wake' }, ctx, (entry) => entry.nextAttemptAt > ctx.now),

    purgeExpired: (now) =>
      serial(async () => {
        const purged = await db.transaction(async () => {
          const ids = expiredFailedIds(await readAll(), now);
          for (const id of ids) {
            await db.run('delete from outbox where id = ?', [id]);
          }
          return ids.length;
        });
        if (purged > 0) {
          notify();
        }
        return purged;
      }),

    counts: () =>
      serial(async () =>
        rowsToCounts(await db.all('select status, count(*) as n from outbox group by status')),
      ),

    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    clear: () =>
      serial(async () => {
        await db.run('delete from outbox');
        notify();
      }),

    close: () => serial(() => db.close()),
  };
}
