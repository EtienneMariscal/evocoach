import { createFakeSqlite, type FakeSqlite } from '@/testing/fake-expo-sqlite';

import type { SqlValue } from '../sql-database';

import {
  databaseName,
  deleteEncryptedDatabase,
  keyName,
  openEncryptedDatabase,
  type EncryptedDatabaseDeps,
  type KeyStore,
} from '../encrypted-database';

const USER = 'a1b2c3d4-0000-4000-8000-000000000001';
const FILE = `evocoach-${USER}.db`;
const KEY_ID = `evocoach.dbkey.${USER}`;
/** La clave que da el primer `randomBytes` de `setup` (todos los bytes a 1), y la segunda (a 2). */
const KEY_1 = '01'.repeat(32);
const KEY_2 = '02'.repeat(32);

type Setup = {
  sqlite: FakeSqlite;
  store: Map<string, string>;
  deps: EncryptedDatabaseDeps;
  randomBytes: jest.Mock<Promise<Uint8Array>, [number]>;
};

function setup(options: { sqlcipher?: boolean } = {}): Setup {
  const sqlite = createFakeSqlite(options);
  const store = new Map<string, string>();
  const keys: KeyStore = {
    get: (name) => Promise.resolve(store.get(name) ?? null),
    set: (name, value) => {
      store.set(name, value);
      return Promise.resolve();
    },
    remove: (name) => {
      store.delete(name);
      return Promise.resolve();
    },
  };
  let seed = 0;
  const randomBytes = jest.fn((count: number) => {
    seed += 1;
    return Promise.resolve(new Uint8Array(count).fill(seed));
  });
  return { sqlite, store, deps: { sqlite, keys, randomBytes }, randomBytes };
}

/** Las mismas dependencias, anotando cada sentencia SQL que llega a la conexión (en orden). */
function withSpy(s: Setup): { deps: EncryptedDatabaseDeps; statements: string[] } {
  const statements: string[] = [];
  const deps: EncryptedDatabaseDeps = {
    ...s.deps,
    sqlite: {
      ...s.sqlite,
      openDatabaseAsync: async (name) => {
        const connection = await s.sqlite.openDatabaseAsync(name);
        return {
          ...connection,
          execAsync: (sql) => {
            statements.push(sql);
            return connection.execAsync(sql);
          },
          getAllAsync: <Row>(sql: string, params: SqlValue[]) => {
            statements.push(sql);
            return connection.getAllAsync<Row>(sql, params);
          },
        };
      },
    },
  };
  return { deps, statements };
}

const tablesOf = async (db: { all(sql: string): Promise<unknown[]> }): Promise<unknown[]> =>
  db.all("select name from sqlite_master where type = 'table' order by name");

describe('nombres', () => {
  it('el fichero y la clave llevan el id del usuario', () => {
    expect(databaseName(USER)).toBe(FILE);
    expect(keyName(USER)).toBe(KEY_ID);
  });

  it.each(['', '../otro', 'a/b', 'a b', 'a.b', 'a\\b', 'ñ', 'x'.repeat(65)])(
    'un id que no sirve para un nombre de fichero se rechaza (%j)',
    async (userId) => {
      const { deps, store, sqlite } = setup();
      expect(() => databaseName(userId)).toThrow(RangeError);
      expect(() => keyName(userId)).toThrow(RangeError);
      await expect(openEncryptedDatabase(userId, deps)).rejects.toThrow(RangeError);
      await expect(deleteEncryptedDatabase(userId, deps)).rejects.toThrow(RangeError);
      expect(store.size).toBe(0);
      expect(sqlite.files.size).toBe(0);
    },
  );

  it('un UUID y los ids con guion bajo o medio sirven', () => {
    expect(databaseName('abc_DEF-123')).toBe('evocoach-abc_DEF-123.db');
    expect(databaseName('x'.repeat(64))).toBe(`evocoach-${'x'.repeat(64)}.db`);
  });
});

describe('la primera apertura', () => {
  it('crea una clave de 256 bits, la guarda y cifra la base con ella', async () => {
    const { deps, store, sqlite, randomBytes } = setup();
    const { db, recreated } = await openEncryptedDatabase(USER, deps);
    expect(recreated).toBe(false);
    expect(randomBytes).toHaveBeenCalledTimes(1);
    expect(randomBytes).toHaveBeenCalledWith(32);
    expect(store.get(KEY_ID)).toBe(KEY_1);
    expect(sqlite.files.get(FILE)?.key).toBe(KEY_1);
    expect((await tablesOf(db)).length).toBeGreaterThan(0);
  });

  it('deja el esquema de la outbox listo', async () => {
    const { deps } = setup();
    const { db } = await openEncryptedDatabase(USER, deps);
    expect(await tablesOf(db)).toEqual([{ name: 'outbox' }]);
    expect(await db.all('pragma user_version')).toEqual([{ user_version: 1 }]);
  });

  it('deja una sola conexión abierta', async () => {
    const { deps, sqlite } = setup();
    await openEncryptedDatabase(USER, deps);
    expect([...sqlite.open]).toEqual([FILE]);
  });

  it('con una fuente de azar que da bytes de menos no escribe nada', async () => {
    const { deps, store, sqlite } = setup();
    const short: EncryptedDatabaseDeps = {
      ...deps,
      randomBytes: () => Promise.resolve(new Uint8Array(16)),
    };
    await expect(openEncryptedDatabase(USER, short)).rejects.toThrow(RangeError);
    expect(store.size).toBe(0);
    expect(sqlite.open.size).toBe(0);
  });
});

describe('abrir de nuevo', () => {
  it('reutiliza la clave y conserva lo escrito', async () => {
    const { deps, store, randomBytes } = setup();
    const first = await openEncryptedDatabase(USER, deps);
    await first.db.run(
      "insert into outbox values ('a', 'u', 'weight', 'k', 'upsert', '{}', 1, 0, 1, 'pending', null, null)",
    );
    await first.db.close();

    const second = await openEncryptedDatabase(USER, deps);
    expect(second.recreated).toBe(false);
    expect(randomBytes).toHaveBeenCalledTimes(1);
    expect(store.get(KEY_ID)).toBe(KEY_1);
    expect(await second.db.all('select id from outbox')).toEqual([{ id: 'a' }]);
  });

  it('cada usuario tiene su fichero y su clave', async () => {
    const { deps, store, sqlite } = setup();
    await openEncryptedDatabase(USER, deps);
    await openEncryptedDatabase('other-user', deps);
    expect([...sqlite.files.keys()].sort()).toEqual([`evocoach-other-user.db`, FILE].sort());
    expect(store.get('evocoach.dbkey.other-user')).toBe(KEY_2);
    expect(store.get(KEY_ID)).toBe(KEY_1);
  });
});

describe('el orden de las sentencias', () => {
  it('comprueba SQLCipher antes de dar la clave, da la clave antes que nada más y fija WAL después', async () => {
    const s = setup();
    const { deps, statements } = withSpy(s);
    await openEncryptedDatabase(USER, deps);
    expect(statements.slice(0, 4)).toEqual([
      'PRAGMA cipher_version',
      `PRAGMA key = "x'${KEY_1}'"`,
      'select count(*) as n from sqlite_master',
      'PRAGMA journal_mode = WAL',
    ]);
  });
});

describe('falla cerrado', () => {
  it('un fallo al cerrar la conexión no tapa el error que lo provocó', async () => {
    const s = setup({ sqlcipher: false });
    const brokenClose: EncryptedDatabaseDeps = {
      ...s.deps,
      sqlite: {
        ...s.sqlite,
        openDatabaseAsync: async (name) => ({
          ...(await s.sqlite.openDatabaseAsync(name)),
          closeAsync: () => Promise.reject(new Error('cierre roto')),
        }),
      },
    };
    await expect(openEncryptedDatabase(USER, brokenClose)).rejects.toThrow(/SQLCipher/);
  });

  it('sin SQLCipher en el binario no escribe nada: ni la base, ni el esquema', async () => {
    const { deps, sqlite } = setup({ sqlcipher: false });
    await expect(openEncryptedDatabase(USER, deps)).rejects.toThrow(/SQLCipher/);
    expect(sqlite.files.get(FILE)?.key).toBeUndefined();
    expect(
      sqlite.files.get(FILE)?.database.prepare('select name from sqlite_master').all(),
    ).toEqual([]);
    expect(sqlite.open.size).toBe(0);
  });

  it('un fallo al leer la clave del almacén no borra la base', async () => {
    const { deps, sqlite } = setup();
    await (await openEncryptedDatabase(USER, deps)).db.close();
    const broken: EncryptedDatabaseDeps = {
      ...deps,
      keys: { ...deps.keys, get: () => Promise.reject(new Error('Keystore no disponible')) },
    };
    await expect(openEncryptedDatabase(USER, broken)).rejects.toThrow('Keystore no disponible');
    expect(sqlite.files.has(FILE)).toBe(true);
  });

  it('un fallo de apertura que no es de clave se propaga y no borra la base', async () => {
    const { deps, sqlite } = setup();
    await (await openEncryptedDatabase(USER, deps)).db.close();
    const failing: EncryptedDatabaseDeps = {
      ...deps,
      sqlite: { ...sqlite, openDatabaseAsync: () => Promise.reject(new Error('disco lleno')) },
    };
    await expect(openEncryptedDatabase(USER, failing)).rejects.toThrow('disco lleno');
    expect(sqlite.files.has(FILE)).toBe(true);
  });
});

describe('clave perdida o que ya no sirve', () => {
  async function withData(setupResult: Setup): Promise<void> {
    const { db } = await openEncryptedDatabase(USER, setupResult.deps);
    await db.run(
      "insert into outbox values ('a', 'u', 'weight', 'k', 'upsert', '{}', 1, 0, 1, 'pending', null, null)",
    );
    await db.close();
  }

  it('sin clave y con fichero: se borra, se avisa y se empieza otra con clave nueva', async () => {
    const s = setup();
    await withData(s);
    s.store.delete(KEY_ID);

    const { db, recreated } = await openEncryptedDatabase(USER, s.deps);
    expect(recreated).toBe(true);
    expect(s.store.get(KEY_ID)).toBe(KEY_2);
    expect(s.sqlite.files.get(FILE)?.key).toBe(KEY_2);
    expect(await db.all('select id from outbox')).toEqual([]);
  });

  it('sin clave y sin fichero no hay nada que borrar y no se avisa', async () => {
    const s = setup();
    const { recreated } = await openEncryptedDatabase(USER, s.deps);
    expect(recreated).toBe(false);
  });

  it('con una clave que no abre el fichero: se borra y se empieza otra con clave nueva', async () => {
    const s = setup();
    await withData(s);
    s.store.set(KEY_ID, 'ff'.repeat(32));

    const { db, recreated } = await openEncryptedDatabase(USER, s.deps);
    expect(recreated).toBe(true);
    expect(s.store.get(KEY_ID)).toBe(KEY_2);
    expect(await db.all('select id from outbox')).toEqual([]);
    expect([...s.sqlite.open]).toEqual([FILE]);
  });

  it('una clave guardada que no tiene el formato se trata como perdida y nunca llega al SQL', async () => {
    const malformed = [
      '',
      'abc',
      'A'.repeat(64),
      `${'0'.repeat(63)}g`,
      `${KEY_1}00`,
      KEY_1.slice(2),
      "' ; drop table outbox; --",
    ];
    for (const bad of malformed) {
      const s = setup();
      await withData(s);
      s.store.set(KEY_ID, bad);
      const file = s.sqlite.files.get(FILE);
      if (file === undefined) {
        throw new Error('falta el fichero');
      }
      // Si se aceptara como clave, abriría el fichero y no se recrearía.
      file.key = bad;

      const { deps, statements } = withSpy(s);
      const { recreated } = await openEncryptedDatabase(USER, deps);
      expect(recreated).toBe(true);
      expect(s.store.get(KEY_ID)).toBe(KEY_2);
      if (bad !== '') {
        expect(statements.filter((sql) => sql.includes(bad))).toEqual([]);
      }
    }
  });

  it('un fichero sin cifrar (de una versión anterior) con clave guardada no se abre: se recrea', async () => {
    const s = setup();
    await withData(s);
    const file = s.sqlite.files.get(FILE);
    if (file === undefined) {
      throw new Error('falta el fichero');
    }
    file.key = null;

    const { recreated } = await openEncryptedDatabase(USER, s.deps);
    expect(recreated).toBe(true);
    expect(s.sqlite.files.get(FILE)?.key).toBe(KEY_2);
  });

  it('si ni la clave nueva abre la base, lanza y no entra en bucle', async () => {
    const s = setup();
    await withData(s);
    s.store.set(KEY_ID, 'ff'.repeat(32));
    // Un módulo cuya base nueva siempre rechaza la clave.
    const stubborn: EncryptedDatabaseDeps = {
      ...s.deps,
      sqlite: {
        ...s.sqlite,
        openDatabaseAsync: () =>
          Promise.resolve({
            execAsync: () => Promise.resolve(),
            runAsync: () => Promise.resolve({ changes: 0 }),
            getAllAsync: <Row>(sql: string) =>
              /cipher_version/.test(sql)
                ? Promise.resolve([{ cipher_version: '4' }] as Row[])
                : Promise.reject(new Error('Error code 26: file is not a database')),
            withTransactionAsync: () => Promise.resolve(),
            closeAsync: () => Promise.resolve(),
          }),
      },
    };
    await expect(openEncryptedDatabase(USER, stubborn)).rejects.toThrow(/new key/);
  });
});

describe('errores que no son un Error', () => {
  it('un rechazo con un texto al abrir se propaga tal cual y no borra la base', async () => {
    const s = setup();
    await (await openEncryptedDatabase(USER, s.deps)).db.close();
    const failing: EncryptedDatabaseDeps = {
      ...s.deps,
      sqlite: { ...s.sqlite, openDatabaseAsync: () => Promise.reject('file is not a database') },
    };
    // Sin `message` no se puede saber qué pasó: no se toma por una clave que no sirve.
    await expect(openEncryptedDatabase(USER, failing)).rejects.toBe('file is not a database');
    expect(s.sqlite.files.has(FILE)).toBe(true);
  });

  it('un borrado que falla con un texto no se toma por «no existe»', async () => {
    const s = setup();
    const failing: EncryptedDatabaseDeps = {
      ...s.deps,
      sqlite: { ...s.sqlite, deleteDatabaseAsync: () => Promise.reject('Database not found') },
    };
    await expect(deleteEncryptedDatabase(USER, failing)).rejects.toBe('Database not found');
  });
});

describe('el esquema', () => {
  it('un paso que falla cierra la base y la deja como estaba, con su clave', async () => {
    const s = setup();
    await expect(
      openEncryptedDatabase(USER, s.deps, ['create table a (x integer)', 'select * from nope']),
    ).rejects.toThrow();
    expect(s.sqlite.open.size).toBe(0);
    expect(s.sqlite.files.has(FILE)).toBe(true);
    expect(s.store.get(KEY_ID)).toBe(KEY_1);
  });

  it('una base de una versión más nueva se rechaza sin borrarla', async () => {
    const s = setup();
    const steps = ['create table a (x integer)', 'create table b (x integer)'];
    await (await openEncryptedDatabase(USER, s.deps, steps)).db.close();
    await expect(openEncryptedDatabase(USER, s.deps, steps.slice(0, 1))).rejects.toThrow(/newer/);
    expect(s.sqlite.open.size).toBe(0);
    expect(s.store.get(KEY_ID)).toBe(KEY_1);
    const { db } = await openEncryptedDatabase(USER, s.deps, steps);
    expect(await tablesOf(db)).toEqual([{ name: 'a' }, { name: 'b' }]);
  });
});

describe('deleteEncryptedDatabase', () => {
  it('borra el fichero y la clave', async () => {
    const s = setup();
    await (await openEncryptedDatabase(USER, s.deps)).db.close();
    await deleteEncryptedDatabase(USER, s.deps);
    expect(s.sqlite.files.has(FILE)).toBe(false);
    expect(s.store.has(KEY_ID)).toBe(false);
  });

  it('sin base ni clave no falla', async () => {
    const s = setup();
    await expect(deleteEncryptedDatabase(USER, s.deps)).resolves.toBeUndefined();
  });

  it('con la base abierta falla y deja la clave (si no, la base quedaría ilegible)', async () => {
    const s = setup();
    await openEncryptedDatabase(USER, s.deps);
    await expect(deleteEncryptedDatabase(USER, s.deps)).rejects.toThrow(/currently open/);
    expect(s.store.get(KEY_ID)).toBe(KEY_1);
    expect(s.sqlite.files.has(FILE)).toBe(true);
  });

  it('no toca la base de otro usuario', async () => {
    const s = setup();
    await (await openEncryptedDatabase(USER, s.deps)).db.close();
    await (await openEncryptedDatabase('other-user', s.deps)).db.close();
    await deleteEncryptedDatabase(USER, s.deps);
    expect([...s.sqlite.files.keys()]).toEqual(['evocoach-other-user.db']);
    expect(s.store.has('evocoach.dbkey.other-user')).toBe(true);
  });
});

describe('la base de la caché de consultas (T6.7)', () => {
  const CACHE_FILE = `evocoach-cache.${USER}.db`;
  const CACHE_KEY_ID = `evocoach.dbkey.cache.${USER}`;
  const SCHEMA = ['create table query_cache (id integer primary key, payload text not null)'];

  it('su fichero y su clave llevan «cache.» antes del id, un punto que un id nunca puede tener', () => {
    expect(databaseName(USER, 'cache')).toBe(CACHE_FILE);
    expect(keyName(USER, 'cache')).toBe(CACHE_KEY_ID);
    expect(databaseName(USER, 'outbox')).toBe(FILE);
    expect(keyName(USER, 'outbox')).toBe(KEY_ID);
  });

  it('ningún id de usuario puede llamarse como la caché de otro', () => {
    // `evocoach-cache.<id>.db` tiene puntos y `evocoach-<id>.db` con `id = "cache.x"` también, pero un id no los admite.
    expect(() => databaseName('cache.other', 'outbox')).toThrow(RangeError);
  });

  it.each(['', '../otro', 'a/b', 'a.b', 'x'.repeat(65)])(
    'un id que no sirve para un nombre de fichero se rechaza también para la caché (%j)',
    async (userId) => {
      const { deps, store, sqlite } = setup();
      expect(() => databaseName(userId, 'cache')).toThrow(RangeError);
      expect(() => keyName(userId, 'cache')).toThrow(RangeError);
      await expect(openEncryptedDatabase(userId, deps, SCHEMA, 'cache')).rejects.toThrow(
        RangeError,
      );
      await expect(deleteEncryptedDatabase(userId, deps, 'cache')).rejects.toThrow(RangeError);
      expect(store.size).toBe(0);
      expect(sqlite.files.size).toBe(0);
    },
  );

  it('se abre con SU esquema, en su fichero y con su propia clave de 256 bits', async () => {
    const { deps, store, sqlite } = setup();
    const { db, recreated } = await openEncryptedDatabase(USER, deps, SCHEMA, 'cache');
    expect(recreated).toBe(false);
    expect(await tablesOf(db)).toEqual([{ name: 'query_cache' }]);
    expect(store.get(CACHE_KEY_ID)).toBe(KEY_1);
    expect(store.has(KEY_ID)).toBe(false);
    expect(sqlite.files.get(CACHE_FILE)?.key).toBe(KEY_1);
    expect(sqlite.files.has(FILE)).toBe(false);
  });

  it('la cola y la caché de un mismo usuario son dos ficheros con dos claves distintas', async () => {
    const { deps, store, sqlite } = setup();
    const outbox = await openEncryptedDatabase(USER, deps);
    const cache = await openEncryptedDatabase(USER, deps, SCHEMA, 'cache');
    expect([...sqlite.files.keys()].sort()).toEqual([CACHE_FILE, FILE].sort());
    expect(store.get(KEY_ID)).toBe(KEY_1);
    expect(store.get(CACHE_KEY_ID)).toBe(KEY_2);
    expect(await tablesOf(outbox.db)).toEqual([{ name: 'outbox' }]);
    expect(await tablesOf(cache.db)).toEqual([{ name: 'query_cache' }]);
  });

  it('perder la clave de la caché empieza una caché nueva y no toca la cola', async () => {
    const s = setup();
    const outbox = await openEncryptedDatabase(USER, s.deps);
    await outbox.db.run(
      "insert into outbox (id, user_id, entity, entity_key, op, payload, created_at, next_attempt_at, status) values ('r', 'u', 'weight', 'k', 'upsert', '{}', 1, 1, 'pending')",
    );
    await outbox.db.close();
    await (await openEncryptedDatabase(USER, s.deps, SCHEMA, 'cache')).db.close();
    s.store.delete(CACHE_KEY_ID);

    const cache = await openEncryptedDatabase(USER, s.deps, SCHEMA, 'cache');
    expect(cache.recreated).toBe(true);
    const again = await openEncryptedDatabase(USER, s.deps);
    expect(again.recreated).toBe(false);
    expect(await again.db.all('select id from outbox')).toEqual([{ id: 'r' }]);
  });

  it('borrar la caché no toca la cola ni su clave', async () => {
    const s = setup();
    await (await openEncryptedDatabase(USER, s.deps)).db.close();
    await (await openEncryptedDatabase(USER, s.deps, SCHEMA, 'cache')).db.close();

    await deleteEncryptedDatabase(USER, s.deps, 'cache');
    expect([...s.sqlite.files.keys()]).toEqual([FILE]);
    expect(s.store.has(CACHE_KEY_ID)).toBe(false);
    expect(s.store.get(KEY_ID)).toBe(KEY_1);
  });

  it('borrar la cola no toca la caché ni su clave', async () => {
    const s = setup();
    await (await openEncryptedDatabase(USER, s.deps)).db.close();
    await (await openEncryptedDatabase(USER, s.deps, SCHEMA, 'cache')).db.close();

    await deleteEncryptedDatabase(USER, s.deps);
    expect([...s.sqlite.files.keys()]).toEqual([CACHE_FILE]);
    expect(s.store.has(KEY_ID)).toBe(false);
    expect(s.store.has(CACHE_KEY_ID)).toBe(true);
  });
});
