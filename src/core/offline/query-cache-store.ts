import { z } from 'zod';

import type { SqlDatabase } from './sql-database';

/**
 * El esquema de la base de la CACHÉ de consultas de cada usuario (`DatabaseKind` `cache`, ADR 0002 «Actualización (T6.7)»): su
 * propio fichero y su propia versión de esquema, aparte de la cola. Una sola fila (`id = 1`) con el volcado de la caché como
 * texto: lo que guarda y lo que lee es de `core/query/query-cache-persistence.ts`, que lo valida (Zod). Solo hacia delante.
 */
export const CACHE_DATABASE_MIGRATIONS: readonly string[] = [
  `
  create table query_cache (
    id integer primary key not null check (id = 1),
    payload text not null,
    saved_at integer not null
  );
  `,
];

const rowSchema = z.object({ payload: z.string() });

const SELECT_SQL = 'select payload from query_cache where id = 1';
const UPSERT_SQL = `
  insert into query_cache (id, payload, saved_at) values (1, ?, ?)
  on conflict (id) do update set payload = excluded.payload, saved_at = excluded.saved_at
`;
const DELETE_SQL = 'delete from query_cache';

/**
 * La caché persistida de UN usuario. Cumple el `QueryCacheStore` de `core/query` (`load` y `save`) sin importarlo: `core/offline`
 * no conoce a `core/query`. Todas las operaciones, `close` incluido, se ejecutan una tras otra (una sola conexión).
 */
export type QueryCacheStoreHandle = {
  /** El último volcado guardado, o `null` si no hay ninguno. */
  load(): Promise<string | null>;
  /** Sustituye el volcado (una sola fila: guardar es siempre «todo o nada»). */
  save(payload: string): Promise<void>;
  /** Borra el volcado. */
  clear(): Promise<void>;
  /** Cierra la base cuando acaben las operaciones en curso. */
  close(): Promise<void>;
};

export function createQueryCacheStore(
  db: SqlDatabase,
  now: () => number = () => Date.now(),
): QueryCacheStoreHandle {
  let tail: Promise<unknown> = Promise.resolve();
  function serial<Result>(work: () => Promise<Result>): Promise<Result> {
    const run = tail.then(work);
    tail = run.catch(() => undefined);
    return run;
  }

  return {
    load: () =>
      serial(async () => {
        const row = rowSchema.safeParse((await db.all(SELECT_SQL))[0]);
        return row.success ? row.data.payload : null;
      }),
    save: (payload) =>
      serial(async () => {
        await db.run(UPSERT_SQL, [payload, now()]);
      }),
    clear: () =>
      serial(async () => {
        await db.run(DELETE_SQL);
      }),
    close: () => serial(() => db.close()),
  };
}
