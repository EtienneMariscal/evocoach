import { DatabaseSync } from 'node:sqlite';

import type { SqliteConnection, SqliteModule } from '@/core/offline';

import { createNodeSqliteConnection } from './node-sqlite';

/**
 * Un `expo-sqlite` con SQLCipher simulado para las pruebas de la apertura cifrada y de `native.ts` (el módulo real necesita el
 * móvil). Cada «fichero» es una base de `node:sqlite` en memoria que guarda con qué clave se creó; cada conexión lleva la clave
 * que se le dio con `PRAGMA key`. Imita lo que importa de SQLCipher (ADR 0009):
 *
 *   - `PRAGMA cipher_version` solo devuelve fila si el «binario» lleva SQLCipher (`sqlcipher: false` simula uno sin él).
 *   - Un fichero nuevo toma la clave de su primera consulta, o queda SIN cifrar si no se dio ninguna.
 *   - Una conexión con otra clave (o sin ella en uno cifrado, o con ella en uno sin cifrar) falla con `file is not a database`.
 *   - `deleteDatabaseAsync` falla si la base está abierta o no existe, como el módulo real.
 */
export type FakeFile = {
  database: DatabaseSync;
  /** `undefined`: aún sin usar. `null`: sin cifrar. Un texto: la clave en hexadecimal. */
  key: string | null | undefined;
};

export type FakeSqlite = SqliteModule & {
  files: Map<string, FakeFile>;
  /** Los nombres con una conexión abierta. */
  open: Set<string>;
};

const NOT_A_DATABASE = 'Error code 26: file is not a database';

export function createFakeSqlite(options: { sqlcipher?: boolean } = {}): FakeSqlite {
  const sqlcipher = options.sqlcipher ?? true;
  const files = new Map<string, FakeFile>();
  const open = new Set<string>();

  function connect(name: string): SqliteConnection {
    let file = files.get(name);
    if (file === undefined) {
      file = { database: new DatabaseSync(':memory:'), key: undefined };
      files.set(name, file);
    }
    const target = file;
    const inner = createNodeSqliteConnection(target.database);
    let providedKey: string | null = null;
    let closed = false;

    /** Antes de cada sentencia: `true` si ya está atendida (los `PRAGMA` de la clave y de la versión de SQLCipher). */
    function intercept(source: string): 'handled' | 'run' {
      if (closed) {
        throw new Error('Access to closed resource');
      }
      const keyPragma = /^\s*pragma\s+key\s*=\s*"x'([0-9a-f]+)'"/i.exec(source);
      if (keyPragma !== null) {
        providedKey = keyPragma[1] ?? null;
        return 'handled';
      }
      if (/^\s*pragma\s+cipher_version/i.test(source)) {
        return 'handled';
      }
      if (target.key === undefined) {
        target.key = providedKey;
      } else if (target.key !== providedKey) {
        throw new Error(NOT_A_DATABASE);
      }
      return 'run';
    }

    return {
      execAsync: (source) =>
        intercept(source) === 'handled' ? Promise.resolve() : inner.execAsync(source),
      runAsync: (source, params) => {
        intercept(source);
        return inner.runAsync(source, params);
      },
      getAllAsync: <Row>(source: string, params: Parameters<typeof inner.getAllAsync>[1]) => {
        if (/^\s*pragma\s+cipher_version/i.test(source)) {
          intercept(source);
          return Promise.resolve(
            (sqlcipher ? [{ cipher_version: '4.17.0 community' }] : []) as Row[],
          );
        }
        intercept(source);
        return inner.getAllAsync<Row>(source, params);
      },
      withTransactionAsync: async (task) => {
        intercept('begin');
        await inner.withTransactionAsync(task);
      },
      closeAsync: () => {
        closed = true;
        open.delete(name);
        return Promise.resolve();
      },
    };
  }

  return {
    files,
    open,
    openDatabaseAsync: (name) => {
      open.add(name);
      return Promise.resolve(connect(name));
    },
    deleteDatabaseAsync: (name) => {
      if (open.has(name)) {
        return Promise.reject(
          new Error(
            `Unable to delete database '${name}' that is currently open. Close it prior to deletion.`,
          ),
        );
      }
      const file = files.get(name);
      if (file === undefined) {
        return Promise.reject(new Error(`Database '${name}' not found`));
      }
      file.database.close();
      files.delete(name);
      return Promise.resolve();
    },
  };
}
