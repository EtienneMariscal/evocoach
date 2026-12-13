import { DatabaseSync } from 'node:sqlite';

import * as ExpoSqlite from 'expo-sqlite';

import { addLogSink, resetLogSinks, type LogRecord } from '@/core/logging';
import type { FakeSecureStore } from '@/core/supabase/testing/fake-secure-store';
import type { FakeSqlite } from '@/testing/fake-expo-sqlite';
import { failureOf } from '@/testing/outbox-fixtures';

import {
  closeOutbox,
  deleteOutbox,
  deleteOutboxIfEmpty,
  deleteQueryCacheStore,
  openOutbox,
  openQueryCacheStore,
  sweepOrphanedLocalData,
} from '../native';
import type { OutboxRepository } from '../outbox-repository';

jest.mock('expo-sqlite', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- jest.mock se eleva sobre los import
  const { createFakeSqlite } = require('@/testing/fake-expo-sqlite');
  return createFakeSqlite();
});
jest.mock('expo-secure-store', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- jest.mock se eleva sobre los import
  const { createFakeSecureStore: create } = require('@/core/supabase/testing/fake-secure-store');
  return create();
});
jest.mock('expo-crypto', () => ({
  getRandomBytesAsync: jest.fn((count: number) => Promise.resolve(new Uint8Array(count).fill(7))),
}));

// Los módulos están sustituidos por los simulados: además de la API de `expo-sqlite` y `expo-secure-store` traen lo que
// ayuda a inspeccionarlos (`files`, `open`, `entries`).
const sqlite = ExpoSqlite as unknown as FakeSqlite;
// eslint-disable-next-line @typescript-eslint/no-require-imports -- el módulo ya está sustituido por jest.mock
const secureStore = require('expo-secure-store') as FakeSecureStore;

const A = 'user-a';
const B = 'user-b';
const KEY_7 = '07'.repeat(32);

/**
 * Hace que la PRIMERA lectura de la clave de una base (no la del índice de ficheros, T6.10, que se lee antes) dé `result`. Un
 * `mockRejectedValueOnce` a secas lo gastaría el índice, que se apunta antes de abrir el fichero.
 */
function interceptNextDatabaseKeyRead(result: () => Promise<string | null>): void {
  const original = secureStore.getItemAsync.getMockImplementation();
  let pending = true;
  secureStore.getItemAsync.mockImplementation((key, options) => {
    if (pending && key.startsWith('evocoach.dbkey.')) {
      pending = false;
      return result();
    }
    return original?.(key, options) ?? Promise.resolve(null);
  });
}

const keystoreDown = (): Promise<string | null> =>
  Promise.reject(new Error('Keystore no disponible'));

const NEW_ROW = (userId: string, id = 'row-1') => ({
  id,
  userId,
  entity: 'weight',
  entityKey: 'weight:2026-12-08',
  op: 'upsert',
  payload: '{"valueKg":72.5}',
});

afterEach(async () => {
  await closeOutbox(A);
  await closeOutbox(B);
  // La caché no tiene `close` público: se borra, que la cierra primero (y deja el módulo como nuevo para la prueba siguiente).
  await deleteQueryCacheStore(A);
  await deleteQueryCacheStore(B);
  sqlite.files.clear();
  sqlite.open.clear();
  secureStore.reset();
});

describe('openOutbox', () => {
  it('abre la outbox del usuario, con la base cifrada y la clave en SecureStore solo de este dispositivo', async () => {
    const { repository, recreated } = await openOutbox(A);
    expect(recreated).toBe(false);
    await repository.enqueue(NEW_ROW(A), 1_000);
    expect((await repository.list()).map((entry) => entry.id)).toEqual(['row-1']);

    expect(secureStore.entries.get(`evocoach.dbkey.${A}`)).toBe(KEY_7);
    expect(secureStore.setItemAsync).toHaveBeenCalledWith(
      `evocoach.dbkey.${A}`,
      KEY_7,
      expect.objectContaining({ keychainAccessible: secureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY }),
    );
    expect(sqlite.files.get(`evocoach-${A}.db`)?.key).toBe(KEY_7);
  });

  it('abre la base una sola vez: las llamadas siguientes devuelven la misma outbox', async () => {
    const [first, second] = await Promise.all([openOutbox(A), openOutbox(A)]);
    expect(second).toBe(first);
    expect(await openOutbox(A)).toBe(first);
    expect(sqlite.files.size).toBe(1);
  });

  it('cada usuario tiene la suya, con su fichero y su clave', async () => {
    const a = await openOutbox(A);
    const b = await openOutbox(B);
    await a.repository.enqueue(NEW_ROW(A), 1_000);
    expect(await b.repository.list()).toEqual([]);
    expect([...sqlite.files.keys()].sort()).toEqual([`evocoach-${A}.db`, `evocoach-${B}.db`]);
    expect(secureStore.entries.has(`evocoach.dbkey.${B}`)).toBe(true);
  });

  it('la outbox de un usuario no acepta filas de otro', async () => {
    const { repository } = await openOutbox(A);
    await expect(repository.enqueue(NEW_ROW(B), 1_000)).rejects.toThrow(RangeError);
  });

  it('un usuario que no sirve para un nombre de fichero se rechaza y no se recuerda', async () => {
    await expect(openOutbox('../otro')).rejects.toThrow(RangeError);
    await expect(openOutbox('../otro')).rejects.toThrow(RangeError);
    expect(sqlite.files.size).toBe(0);
  });

  it('una apertura que falla no se recuerda: la siguiente llamada vuelve a probar', async () => {
    interceptNextDatabaseKeyRead(keystoreDown);
    await expect(openOutbox(A)).rejects.toThrow('Keystore no disponible');
    const { repository } = await openOutbox(A);
    expect(await repository.list()).toEqual([]);
  });

  it('avisa si hubo que empezar una base nueva porque la clave se perdió', async () => {
    const first = await openOutbox(A);
    await first.repository.enqueue(NEW_ROW(A), 1_000);
    await closeOutbox(A);
    secureStore.entries.delete(`evocoach.dbkey.${A}`);

    const second = await openOutbox(A);
    expect(second.recreated).toBe(true);
    expect(await second.repository.list()).toEqual([]);
  });
});

describe('cerrar mientras se abre', () => {
  it('cerrar una apertura que acaba fallando no lanza, y una apertura nueva no se pierde por ello', async () => {
    let failFirst: (error: Error) => void = () => undefined;
    let reading: () => void = () => undefined;
    const readStarted = new Promise<void>((resolve) => {
      reading = resolve;
    });
    interceptNextDatabaseKeyRead(
      () =>
        new Promise<string | null>((_, reject) => {
          failFirst = reject;
          reading();
        }),
    );
    const first = openOutbox(A).catch(() => 'failed');
    const closing = closeOutbox(A);
    const second = openOutbox(A);
    // La lectura de la clave empieza un poco después (antes se apunta el fichero en el índice).
    await readStarted;
    failFirst(new Error('Keystore no disponible'));

    await expect(closing).resolves.toBeUndefined();
    expect(await first).toBe('failed');
    const handle = await second;
    expect(await openOutbox(A)).toBe(handle);
  });
});

describe('closeOutbox', () => {
  it('cierra la conexión pero conserva la base y la clave: al abrir otra vez, lo escrito sigue ahí', async () => {
    const first = await openOutbox(A);
    await first.repository.enqueue(NEW_ROW(A), 1_000);
    await closeOutbox(A);
    expect(sqlite.open.size).toBe(0);

    const second = await openOutbox(A);
    expect(second).not.toBe(first);
    expect(second.recreated).toBe(false);
    expect((await second.repository.list()).map((entry) => entry.id)).toEqual(['row-1']);
  });

  it('cerrar la de un usuario no cierra la de otro', async () => {
    await openOutbox(A);
    const b = await openOutbox(B);
    await closeOutbox(A);
    expect([...sqlite.open]).toEqual([`evocoach-${B}.db`]);
    expect(await b.repository.list()).toEqual([]);
  });

  it('cerrar una que no está abierta no hace nada', async () => {
    await expect(closeOutbox(A)).resolves.toBeUndefined();
  });
});

describe('deleteOutbox', () => {
  it('cierra y borra la base y la clave de ese usuario, y la siguiente apertura empieza de cero', async () => {
    const first = await openOutbox(A);
    await first.repository.enqueue(NEW_ROW(A), 1_000);
    await openOutbox(B);

    await deleteOutbox(A);
    expect(sqlite.files.has(`evocoach-${A}.db`)).toBe(false);
    expect(secureStore.entries.has(`evocoach.dbkey.${A}`)).toBe(false);
    expect(sqlite.files.has(`evocoach-${B}.db`)).toBe(true);

    const second = await openOutbox(A);
    expect(second.recreated).toBe(false);
    expect(await second.repository.list()).toEqual([]);
  });

  it('lee y borra la clave con las mismas opciones que la guardó', async () => {
    await openOutbox(A);
    await closeOutbox(A);
    await openOutbox(A);
    const options = expect.objectContaining({
      keychainAccessible: secureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
    });
    expect(secureStore.getItemAsync).toHaveBeenLastCalledWith(`evocoach.dbkey.${A}`, options);
    await deleteOutbox(A);
    expect(secureStore.deleteItemAsync).toHaveBeenCalledWith(`evocoach.dbkey.${A}`, options);
  });

  it('borrar la de un usuario que nunca se abrió no falla', async () => {
    await expect(deleteOutbox(A)).resolves.toBeUndefined();
  });
});

describe('openQueryCacheStore (T6.7)', () => {
  const CACHE_FILE = (userId: string) => `evocoach-cache.${userId}.db`;
  const CACHE_KEY = (userId: string) => `evocoach.dbkey.cache.${userId}`;

  it('abre la caché del usuario en SU fichero cifrado, con su propia clave solo de este dispositivo', async () => {
    const store = await openQueryCacheStore(A);
    await store.save('{"v":1}');
    expect(await store.load()).toBe('{"v":1}');

    expect(sqlite.files.get(CACHE_FILE(A))?.key).toBe(KEY_7);
    expect(secureStore.entries.get(CACHE_KEY(A))).toBe(KEY_7);
    expect(secureStore.setItemAsync).toHaveBeenCalledWith(
      CACHE_KEY(A),
      KEY_7,
      expect.objectContaining({ keychainAccessible: secureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY }),
    );
    // La cola de ese usuario ni se ha abierto: la caché no depende de ella.
    expect(sqlite.files.has(`evocoach-${A}.db`)).toBe(false);
  });

  it('abre la base una sola vez: las llamadas siguientes devuelven el mismo almacén', async () => {
    const [first, second] = await Promise.all([openQueryCacheStore(A), openQueryCacheStore(A)]);
    expect(second).toBe(first);
    expect(await openQueryCacheStore(A)).toBe(first);
    expect(sqlite.files.size).toBe(1);
  });

  it('cada usuario tiene la suya', async () => {
    const a = await openQueryCacheStore(A);
    const b = await openQueryCacheStore(B);
    await a.save('de A');
    expect(await b.load()).toBeNull();
    expect([...sqlite.files.keys()].sort()).toEqual([CACHE_FILE(A), CACHE_FILE(B)].sort());
  });

  it('convive con la cola del mismo usuario sin tocarla', async () => {
    const { repository } = await openOutbox(A);
    await repository.enqueue(NEW_ROW(A), 1_000);
    const cache = await openQueryCacheStore(A);
    await cache.save('x');

    expect((await repository.list()).map((entry) => entry.id)).toEqual(['row-1']);
    expect(await cache.load()).toBe('x');
    expect([...sqlite.open].sort()).toEqual([CACHE_FILE(A), `evocoach-${A}.db`].sort());
  });

  it('un usuario que no sirve para un nombre de fichero se rechaza y no se recuerda', async () => {
    await expect(openQueryCacheStore('../otro')).rejects.toThrow(RangeError);
    await expect(openQueryCacheStore('../otro')).rejects.toThrow(RangeError);
    expect(sqlite.files.size).toBe(0);
  });

  it('una apertura que falla no se recuerda: la siguiente llamada vuelve a probar', async () => {
    interceptNextDatabaseKeyRead(keystoreDown);
    await expect(openQueryCacheStore(A)).rejects.toThrow('Keystore no disponible');
    const store = await openQueryCacheStore(A);
    expect(await store.load()).toBeNull();
  });

  it('si se perdió la clave empieza una caché nueva sin avisar de nada: solo hay que volver a leer del servidor', async () => {
    // Un fichero de caché que ya existía, cifrado con una clave que el móvil ya no tiene.
    sqlite.files.set(`evocoach-cache.${A}.db`, {
      database: new DatabaseSync(':memory:'),
      key: 'aa'.repeat(32),
    });

    const store = await openQueryCacheStore(A);
    expect(await store.load()).toBeNull();
    expect(sqlite.files.get(`evocoach-cache.${A}.db`)?.key).toBe(KEY_7);
    expect(secureStore.entries.get(`evocoach.dbkey.cache.${A}`)).toBe(KEY_7);
  });
});

describe('deleteQueryCacheStore (T6.7)', () => {
  it('cierra y borra la caché y su clave de ese usuario, y la siguiente apertura empieza de cero', async () => {
    const first = await openQueryCacheStore(A);
    await first.save('de A');
    await openQueryCacheStore(B);

    await deleteQueryCacheStore(A);
    expect(sqlite.files.has(`evocoach-cache.${A}.db`)).toBe(false);
    expect(secureStore.entries.has(`evocoach.dbkey.cache.${A}`)).toBe(false);
    expect(sqlite.files.has(`evocoach-cache.${B}.db`)).toBe(true);

    const second = await openQueryCacheStore(A);
    expect(second).not.toBe(first);
    expect(await second.load()).toBeNull();
  });

  it('no toca la cola del mismo usuario', async () => {
    const { repository } = await openOutbox(A);
    await repository.enqueue(NEW_ROW(A), 1_000);
    await openQueryCacheStore(A);

    await deleteQueryCacheStore(A);
    expect(sqlite.files.has(`evocoach-${A}.db`)).toBe(true);
    expect(secureStore.entries.has(`evocoach.dbkey.${A}`)).toBe(true);
    expect((await repository.list()).map((entry) => entry.id)).toEqual(['row-1']);
  });

  it('borrar la de un usuario que nunca se abrió no falla', async () => {
    await expect(deleteQueryCacheStore(A)).resolves.toBeUndefined();
  });

  it('borrar mientras se está abriendo espera a que acabe de abrirse y la borra: no queda nada', async () => {
    const opening = openQueryCacheStore(A);
    const deleting = deleteQueryCacheStore(A);
    await opening;
    await deleting;
    expect(sqlite.files.size).toBe(0);
    expect(secureStore.entries.size).toBe(0);
  });

  it('abrir justo después de borrar espera al borrado: no se abre un fichero a medio borrar', async () => {
    await openQueryCacheStore(A);
    const deleting = deleteQueryCacheStore(A);
    const reopening = openQueryCacheStore(A);
    await deleting;
    const store = await reopening;
    expect(await store.load()).toBeNull();
    expect(sqlite.files.has(`evocoach-cache.${A}.db`)).toBe(true);
  });

  it('un borrado que falla no impide el siguiente intento', async () => {
    await (await openQueryCacheStore(A)).save('x');
    secureStore.deleteItemAsync.mockRejectedValueOnce(new Error('Keystore no disponible'));
    await expect(deleteQueryCacheStore(A)).rejects.toThrow('Keystore no disponible');
    await expect(deleteQueryCacheStore(A)).resolves.toBeUndefined();
    expect(sqlite.files.has(`evocoach-cache.${A}.db`)).toBe(false);
  });

  it('borrar un usuario que no sirve para un nombre de fichero falla', async () => {
    await expect(deleteQueryCacheStore('../otro')).rejects.toThrow(RangeError);
  });

  it('borrar una caché cuya apertura falló no falla (no hay nada abierto que cerrar)', async () => {
    interceptNextDatabaseKeyRead(keystoreDown);
    await expect(openQueryCacheStore(A)).rejects.toThrow('Keystore no disponible');
    await expect(deleteQueryCacheStore(A)).resolves.toBeUndefined();
  });
});

describe('el índice de ficheros de cuentas (T6.10)', () => {
  const INDEX = 'evocoach.dbindex';
  const indexed = (): string[] => JSON.parse(secureStore.entries.get(INDEX) ?? '[]') as string[];

  it('abrir la cola y la caché de una cuenta las apunta', async () => {
    await openOutbox(A);
    await openQueryCacheStore(A);
    expect(indexed()).toEqual([`outbox:${A}`, `cache:${A}`]);
  });

  it('se apunta ANTES de abrir: si abrir falla a medias, el fichero que haya quedado ya está apuntado', async () => {
    interceptNextDatabaseKeyRead(keystoreDown);
    await expect(openOutbox(A)).rejects.toThrow('Keystore no disponible');
    expect(indexed()).toEqual([`outbox:${A}`]);
  });

  it('abrir la misma cuenta otra vez no lo duplica', async () => {
    await openOutbox(A);
    await closeOutbox(A);
    await openOutbox(A);
    expect(indexed()).toEqual([`outbox:${A}`]);
  });

  it('borrar la cola o la caché quita SOLO ese fichero; al quitar el último desaparece el índice', async () => {
    await openOutbox(A);
    await openQueryCacheStore(A);
    await deleteOutbox(A);
    expect(indexed()).toEqual([`cache:${A}`]);
    await deleteQueryCacheStore(A);
    expect(secureStore.entries.has(INDEX)).toBe(false);
  });

  it('un índice que no se puede escribir no impide abrir ni borrar: solo se avisa', async () => {
    const records: LogRecord[] = [];
    addLogSink((record) => records.push(record));
    secureStore.setItemAsync.mockImplementation((key, value) => {
      if (key === INDEX) {
        return Promise.reject(new Error('Keystore llena'));
      }
      secureStore.entries.set(key, value);
      return Promise.resolve();
    });
    try {
      const { repository } = await openOutbox(A);
      expect(await repository.list()).toEqual([]);
      await expect(deleteOutbox(A)).resolves.toBeUndefined();
      expect(sqlite.files.has(`evocoach-${A}.db`)).toBe(false);
      // Se avisa del intento de apuntar al abrir (quitar una ficha que no estaba no escribe nada), con el tipo de fichero y sin la cuenta.
      const warned = records.filter((record) => record.event === 'local_data.index_failed');
      expect(warned.map((record) => [record.level, record.fields])).toEqual([
        ['warn', { name: 'Error', reason: 'outbox' }],
      ]);
    } finally {
      resetLogSinks();
      secureStore.setItemAsync.mockImplementation((key, value) => {
        secureStore.entries.set(key, value);
        return Promise.resolve();
      });
    }
  });
});

const failedRow =
  (userId: string, id: string, at: number) => async (repository: OutboxRepository) => {
    await repository.enqueue(NEW_ROW(userId, id), at);
    await repository.apply(id, { type: 'claim' }, { now: at, random: () => 0 });
    await repository.apply(
      id,
      { type: 'fail', failure: failureOf('forbidden', { code: '42501', status: 403 }) },
      { now: at, random: () => 0 },
    );
  };

describe('deleteOutboxIfEmpty (T6.10)', () => {
  it('una cola vacía y cerrada se borra con su clave y su entrada del índice', async () => {
    await openOutbox(A);
    await closeOutbox(A);
    await expect(deleteOutboxIfEmpty(A)).resolves.toBe(true);
    expect(sqlite.files.has(`evocoach-${A}.db`)).toBe(false);
    expect(secureStore.entries.has(`evocoach.dbkey.${A}`)).toBe(false);
    expect(secureStore.entries.has('evocoach.dbindex')).toBe(false);
    expect(sqlite.open.size).toBe(0);
  });

  it('una cola con una escritura sin enviar se CONSERVA (cerrada), con su clave y su entrada del índice', async () => {
    const { repository } = await openOutbox(A);
    await repository.enqueue(NEW_ROW(A), 1_000);
    await closeOutbox(A);

    await expect(deleteOutboxIfEmpty(A)).resolves.toBe(false);
    expect(sqlite.files.has(`evocoach-${A}.db`)).toBe(true);
    expect(secureStore.entries.has(`evocoach.dbkey.${A}`)).toBe(true);
    expect(sqlite.open.size).toBe(0);
    expect(secureStore.entries.get('evocoach.dbindex')).toBe(JSON.stringify([`outbox:${A}`]));
    // Al volver a abrirla, la escritura sigue ahí.
    expect((await (await openOutbox(A)).repository.list()).map((entry) => entry.id)).toEqual([
      'row-1',
    ]);
  });

  it('una cola que ya está abierta la usa una sesión: no se toca', async () => {
    await openOutbox(A);
    await expect(deleteOutboxIfEmpty(A)).resolves.toBe(false);
    expect(sqlite.files.has(`evocoach-${A}.db`)).toBe(true);
    expect(sqlite.open.has(`evocoach-${A}.db`)).toBe(true);
  });

  it('una rechazada de hace más de 30 días se purga y la cola queda vacía', async () => {
    const { repository } = await openOutbox(A);
    await failedRow(A, 'vieja', 1_000)(repository);
    await closeOutbox(A);
    await expect(deleteOutboxIfEmpty(A)).resolves.toBe(true);
  });

  it('una rechazada reciente cuenta como escritura: se conserva', async () => {
    const { repository } = await openOutbox(A);
    await failedRow(A, 'nueva', Date.now())(repository);
    await closeOutbox(A);
    await expect(deleteOutboxIfEmpty(A)).resolves.toBe(false);
  });

  it('si la cola no se puede abrir, lanza (y no borra nada)', async () => {
    interceptNextDatabaseKeyRead(keystoreDown);
    await expect(deleteOutboxIfEmpty(A)).rejects.toThrow('Keystore no disponible');
  });
});

describe('sweepOrphanedLocalData (T6.10)', () => {
  const indexToken = (token: string): void => {
    const current = JSON.parse(secureStore.entries.get('evocoach.dbindex') ?? '[]') as string[];
    secureStore.entries.set('evocoach.dbindex', JSON.stringify([...current, token]));
  };

  /**
   * Lo que una cuenta dejó en un arranque ANTERIOR: ficheros y claves ya en el dispositivo, sin nada abierto en este proceso. La
   * cola se crea de verdad y se cierra; la caché se escribe directamente (abrirla la dejaría abierta hasta el final de la prueba).
   */
  async function leftBehind(userId: string, options: { rows?: number } = {}): Promise<void> {
    const { repository } = await openOutbox(userId);
    for (let i = 0; i < (options.rows ?? 0); i += 1) {
      await repository.enqueue(NEW_ROW(userId, `row-${i + 1}`), 1_000);
    }
    await closeOutbox(userId);
    sqlite.files.set(`evocoach-cache.${userId}.db`, {
      database: new DatabaseSync(':memory:'),
      key: KEY_7,
    });
    secureStore.entries.set(`evocoach.dbkey.cache.${userId}`, KEY_7);
    indexToken(`cache:${userId}`);
  }

  it('borra la caché y la cola vacía de las cuentas que ya no tienen sesión, y deja las de la actual', async () => {
    await leftBehind(A);
    await leftBehind(B);

    await expect(sweepOrphanedLocalData(() => B)).resolves.toEqual({
      deleted: 2,
      kept: 0,
      failed: 0,
    });
    expect([...sqlite.files.keys()].sort()).toEqual(
      [`evocoach-${B}.db`, `evocoach-cache.${B}.db`].sort(),
    );
    expect(secureStore.entries.has(`evocoach.dbkey.${A}`)).toBe(false);
    expect(secureStore.entries.has(`evocoach.dbkey.cache.${A}`)).toBe(false);
    expect(JSON.parse(secureStore.entries.get('evocoach.dbindex') ?? '[]')).toEqual([
      `outbox:${B}`,
      `cache:${B}`,
    ]);
  });

  it('sin sesión (null) barre todas las cuentas', async () => {
    await leftBehind(A);
    await leftBehind(B);
    await expect(sweepOrphanedLocalData(() => null)).resolves.toEqual({
      deleted: 4,
      kept: 0,
      failed: 0,
    });
    expect(sqlite.files.size).toBe(0);
    expect(secureStore.entries.size).toBe(0);
  });

  it('la cola con escrituras de una cuenta que se fue se conserva (una sesión caducada no pierde nada) y su caché se borra', async () => {
    await leftBehind(A, { rows: 1 });

    await expect(sweepOrphanedLocalData(() => B)).resolves.toEqual({
      deleted: 1,
      kept: 1,
      failed: 0,
    });
    expect(sqlite.files.has(`evocoach-${A}.db`)).toBe(true);
    expect(sqlite.files.has(`evocoach-cache.${A}.db`)).toBe(false);
    expect(secureStore.entries.has(`evocoach.dbkey.${A}`)).toBe(true);
    expect(JSON.parse(secureStore.entries.get('evocoach.dbindex') ?? '[]')).toEqual([
      `outbox:${A}`,
    ]);
  });

  it('lo que una sesión ya tiene abierto no se barre aunque su cuenta aún no figure como actual', async () => {
    await leftBehind(A);
    await openOutbox(A);
    await openQueryCacheStore(A);

    await expect(sweepOrphanedLocalData(() => null)).resolves.toEqual({
      deleted: 0,
      kept: 2,
      failed: 0,
    });
    expect(sqlite.open.has(`evocoach-${A}.db`)).toBe(true);
    expect(sqlite.open.has(`evocoach-cache.${A}.db`)).toBe(true);
  });

  it('lo barrido no vuelve a salir en el siguiente arranque', async () => {
    await leftBehind(A);
    await sweepOrphanedLocalData(() => null);
    await expect(sweepOrphanedLocalData(() => null)).resolves.toEqual({
      deleted: 0,
      kept: 0,
      failed: 0,
    });
  });

  it('no hace nada si no hay nada apuntado', async () => {
    await expect(sweepOrphanedLocalData(() => A)).resolves.toEqual({
      deleted: 0,
      kept: 0,
      failed: 0,
    });
  });
});
