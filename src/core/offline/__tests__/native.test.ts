import { DatabaseSync } from 'node:sqlite';

import * as ExpoSqlite from 'expo-sqlite';

import type { FakeSecureStore } from '@/core/supabase/testing/fake-secure-store';
import type { FakeSqlite } from '@/testing/fake-expo-sqlite';

import {
  closeOutbox,
  deleteOutbox,
  deleteQueryCacheStore,
  openOutbox,
  openQueryCacheStore,
} from '../native';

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
    secureStore.getItemAsync.mockRejectedValueOnce(new Error('Keystore no disponible'));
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
    secureStore.getItemAsync.mockImplementationOnce(
      () =>
        new Promise<string | null>((_, reject) => {
          failFirst = reject;
        }),
    );
    const first = openOutbox(A).catch(() => 'failed');
    const closing = closeOutbox(A);
    const second = openOutbox(A);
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
    secureStore.getItemAsync.mockRejectedValueOnce(new Error('Keystore no disponible'));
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
    secureStore.getItemAsync.mockRejectedValueOnce(new Error('Keystore no disponible'));
    await expect(openQueryCacheStore(A)).rejects.toThrow('Keystore no disponible');
    await expect(deleteQueryCacheStore(A)).resolves.toBeUndefined();
  });
});
