import { createNodeSqliteConnection } from '@/testing/node-sqlite';

import { migrateDatabase } from '../database-schema';
import { CACHE_DATABASE_MIGRATIONS, createQueryCacheStore } from '../query-cache-store';
import { wrapConnection, type SqlDatabase } from '../sql-database';

async function newDatabase(): Promise<SqlDatabase> {
  const db = wrapConnection(createNodeSqliteConnection());
  await migrateDatabase(db, CACHE_DATABASE_MIGRATIONS);
  return db;
}

async function setup(now: () => number = () => 1_000) {
  const db = await newDatabase();
  return { db, store: createQueryCacheStore(db, now) };
}

describe('esquema de la caché', () => {
  it('crea una sola tabla, query_cache, y deja la versión en 1', async () => {
    const db = await newDatabase();
    expect(
      await db.all("select name from sqlite_master where type = 'table' order by name"),
    ).toEqual([{ name: 'query_cache' }]);
    expect(await db.all('pragma user_version')).toEqual([{ user_version: 1 }]);
  });

  it('solo admite la fila 1: el volcado es uno solo', async () => {
    const db = await newDatabase();
    await expect(
      db.run("insert into query_cache (id, payload, saved_at) values (2, 'x', 1)"),
    ).rejects.toThrow();
  });
});

describe('createQueryCacheStore', () => {
  it('sin nada guardado, load da null', async () => {
    const { store } = await setup();
    expect(await store.load()).toBeNull();
  });

  it('guarda el volcado tal cual y lo devuelve', async () => {
    const { store } = await setup();
    const payload = JSON.stringify({ q: ['ñ', '😀', '"comillas"'] });
    await store.save(payload);
    expect(await store.load()).toBe(payload);
  });

  it('guardar otra vez sustituye el volcado: sigue habiendo una sola fila', async () => {
    const { db, store } = await setup();
    await store.save('primero');
    await store.save('segundo');
    expect(await store.load()).toBe('segundo');
    expect(await db.all('select id from query_cache')).toEqual([{ id: 1 }]);
  });

  it('apunta cuándo se guardó, con el reloj que se le da', async () => {
    let clock = 5_000;
    const { db, store } = await setup(() => clock);
    await store.save('a');
    expect(await db.all('select saved_at from query_cache')).toEqual([{ saved_at: 5_000 }]);
    clock = 9_000;
    await store.save('b');
    expect(await db.all('select saved_at from query_cache')).toEqual([{ saved_at: 9_000 }]);
  });

  it('clear borra el volcado, y sin volcado no falla', async () => {
    const { store } = await setup();
    await expect(store.clear()).resolves.toBeUndefined();
    await store.save('a');
    await store.clear();
    expect(await store.load()).toBeNull();
  });

  it('una fila ilegible (no es texto) se trata como si no hubiera nada', async () => {
    const { db, store } = await setup();
    await db.run("insert into query_cache (id, payload, saved_at) values (1, x'00ff', 1)");
    expect(await store.load()).toBeNull();
  });

  it('las operaciones se ejecutan una tras otra, en el orden en que se piden', async () => {
    const { store } = await setup();
    const results = await Promise.all([
      store.load(),
      store.save('uno'),
      store.load(),
      store.save('dos'),
      store.load(),
      store.clear(),
      store.load(),
    ]);
    expect(results).toEqual([null, undefined, 'uno', undefined, 'dos', undefined, null]);
  });

  it('con una base asíncrona de verdad, una operación no empieza hasta que acaba la anterior', async () => {
    // `node:sqlite` responde en el acto y disimularía una cola que no espera: aquí cada llamada queda a medias hasta que se libera.
    const events: string[] = [];
    const releases: (() => void)[] = [];
    function pending(name: string): Promise<void> {
      events.push(`start ${name}`);
      return new Promise<void>((resolve) => {
        releases.push(() => {
          events.push(`end ${name}`);
          resolve();
        });
      });
    }
    const slow: SqlDatabase = {
      exec: () => Promise.resolve(),
      run: async (sql) => {
        await pending(sql.includes('insert') ? 'save' : 'clear');
        return { changes: 1 };
      },
      all: async () => {
        await pending('load');
        return [];
      },
      transaction: () => Promise.reject(new Error('el almacén no usa transacciones')),
      close: () => pending('close'),
    };
    const store = createQueryCacheStore(slow, () => 1);

    const all = Promise.all([store.save('a'), store.load(), store.clear(), store.close()]);
    for (const name of ['save', 'load', 'clear', 'close']) {
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      // Solo ha empezado la que toca: las demás esperan en la cola.
      expect(events.at(-1)).toBe(`start ${name}`);
      expect(releases).toHaveLength(1);
      releases.shift()?.();
    }
    await all;
    expect(events).toEqual([
      'start save',
      'end save',
      'start load',
      'end load',
      'start clear',
      'end clear',
      'start close',
      'end close',
    ]);
  });

  it('una operación que falla no bloquea las siguientes', async () => {
    const { db } = await setup();
    const run = jest.spyOn(db, 'run').mockRejectedValueOnce(new Error('disco lleno'));
    const store = createQueryCacheStore(db, () => 1);
    const failing = store.save('a');
    const next = store.save('b');
    await expect(failing).rejects.toThrow('disco lleno');
    await expect(next).resolves.toBeUndefined();
    expect(await store.load()).toBe('b');
    run.mockRestore();
  });

  it('close cierra la base cuando acaban las operaciones en curso, y después ya no se puede usar', async () => {
    const { store } = await setup();
    const saving = store.save('a');
    const closing = store.close();
    await expect(saving).resolves.toBeUndefined();
    await expect(closing).resolves.toBeUndefined();
    await expect(store.load()).rejects.toThrow();
  });

  it('usa Date.now si no se le da reloj', async () => {
    const db = await newDatabase();
    const store = createQueryCacheStore(db);
    const before = Date.now();
    await store.save('a');
    const rows = (await db.all('select saved_at from query_cache')) as { saved_at: number }[];
    expect(rows[0]?.saved_at).toBeGreaterThanOrEqual(before);
    expect(rows[0]?.saved_at).toBeLessThanOrEqual(Date.now());
  });
});
