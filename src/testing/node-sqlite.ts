import { DatabaseSync } from 'node:sqlite';

import type { SqlValue, SqliteConnection } from '@/core/offline';

/**
 * Una conexión de `expo-sqlite` simulada con el SQLite que lleva Node (`node:sqlite`), para probar el esquema y el repositorio
 * de la outbox con SQL de verdad: Jest no ejecuta el módulo nativo. Hace lo mismo que `SQLiteDatabase` en lo que usa la app
 * (`execAsync`, `runAsync`, `getAllAsync`, `withTransactionAsync`, `closeAsync`). Sin cifrado: eso lo simula `fake-expo-sqlite.ts`.
 */
/** Como el módulo real, un fallo es una promesa rechazada, no una excepción al llamar. */
function settle<Result>(work: () => Result): Promise<Result> {
  try {
    return Promise.resolve(work());
  } catch (error) {
    return Promise.reject(error instanceof Error ? error : new Error(String(error)));
  }
}

export function createNodeSqliteConnection(
  database = new DatabaseSync(':memory:'),
): SqliteConnection {
  return {
    execAsync: (source) => settle(() => database.exec(source)),
    runAsync: (source, params: SqlValue[]) =>
      settle(() => ({ changes: Number(database.prepare(source).run(...params).changes) })),
    getAllAsync: <Row>(source: string, params: SqlValue[]) =>
      settle(() => database.prepare(source).all(...params) as Row[]),
    withTransactionAsync: async (task) => {
      database.exec('begin');
      try {
        await task();
      } catch (error) {
        database.exec('rollback');
        throw error;
      }
      database.exec('commit');
    },
    closeAsync: () =>
      settle(() => {
        if (database.isOpen) {
          database.close();
        }
      }),
  };
}
