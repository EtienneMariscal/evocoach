import * as ExpoSqlite from 'expo-sqlite';

import type { FakeSecureStore } from '@/core/supabase/testing/fake-secure-store';
import type { FakeSqlite } from '@/testing/fake-expo-sqlite';

import { closeOutbox, deleteOutbox, openOutbox } from '../native';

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
