import { getRandomBytesAsync } from 'expo-crypto';
import {
  WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  deleteItemAsync,
  getItemAsync,
  setItemAsync,
  type SecureStoreOptions,
} from 'expo-secure-store';
import { deleteDatabaseAsync, openDatabaseAsync } from 'expo-sqlite';

import {
  deleteEncryptedDatabase,
  openEncryptedDatabase,
  type EncryptedDatabaseDeps,
} from './encrypted-database';
import { createOutboxRepository, type OutboxRepository } from './outbox-repository';
import {
  CACHE_DATABASE_MIGRATIONS,
  createQueryCacheStore,
  type QueryCacheStoreHandle,
} from './query-cache-store';

/**
 * El único fichero de `core/offline` que importa los módulos nativos (`expo-sqlite`, `expo-secure-store`, `expo-crypto`; la
 * regla `offline-native-only-here` de `npm run deps` lo vigila). Une la apertura cifrada de `encrypted-database.ts` con ellos y
 * guarda UNA conexión por usuario. Sin variante web: la web es la landing (ADR 0019).
 */

const KEY_OPTIONS: SecureStoreOptions = {
  // La clave de la base no sale del dispositivo ni se usa con el móvil bloqueado (no hay sincronización en segundo plano).
  keychainAccessible: WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};

const deps: EncryptedDatabaseDeps = {
  sqlite: { openDatabaseAsync: (name) => openDatabaseAsync(name), deleteDatabaseAsync },
  keys: {
    get: (name) => getItemAsync(name, KEY_OPTIONS),
    set: (name, value) => setItemAsync(name, value, KEY_OPTIONS),
    remove: (name) => deleteItemAsync(name, KEY_OPTIONS),
  },
  randomBytes: getRandomBytesAsync,
};

/** La outbox abierta de un usuario. */
export type OutboxHandle = {
  repository: OutboxRepository;
  /** `true` si hubo que empezar una base nueva y se perdió lo que no se había sincronizado (ver `OpenedDatabase`). */
  recreated: boolean;
};

const handles = new Map<string, Promise<OutboxHandle>>();

/**
 * La outbox de `userId`, abierta (se abre una sola vez: las llamadas siguientes devuelven la misma). Si la apertura falla se
 * olvida el intento y la siguiente llamada vuelve a probar. Lanza con un `userId` que no sirve para un nombre de fichero.
 */
export function openOutbox(userId: string): Promise<OutboxHandle> {
  const existing = handles.get(userId);
  if (existing !== undefined) {
    return existing;
  }
  const opening = openEncryptedDatabase(userId, deps).then(({ db, recreated }) => ({
    repository: createOutboxRepository(db, userId),
    recreated,
  }));
  handles.set(userId, opening);
  opening.catch(() => {
    if (handles.get(userId) === opening) {
      handles.delete(userId);
    }
  });
  return opening;
}

/** Cierra la outbox de `userId` (cuando acaben las operaciones en curso). La base y su clave se conservan. */
export async function closeOutbox(userId: string): Promise<void> {
  const opening = handles.get(userId);
  if (opening === undefined) {
    return;
  }
  handles.delete(userId);
  // Una apertura que falló no deja nada abierto que cerrar.
  const handle = await opening.catch(() => null);
  await handle?.repository.close();
}

/** Cierra y BORRA la base de `userId` y su clave: cerrar sesión descartando lo pendiente, borrar la cuenta (ADR 0009). */
export async function deleteOutbox(userId: string): Promise<void> {
  await closeOutbox(userId);
  await deleteEncryptedDatabase(userId, deps);
}

/**
 * La caché de consultas persistida de cada usuario (T6.7, ADR 0002), en SU fichero cifrado (`DatabaseKind` `cache`, con su propia
 * clave): desechable, así que si hay que empezar una base nueva (clave perdida) no se avisa de nada, solo se vuelve a leer del
 * servidor. Abrir y borrar la de UN usuario se ejecutan una tras otra (`inLifecycle`): borrar al cerrar sesión y volver a abrir
 * al iniciarla no pueden pisarse (el fichero no se borra abierto ni se abre a medio borrar).
 */
const cacheHandles = new Map<string, Promise<QueryCacheStoreHandle>>();
const cacheLifecycle = new Map<string, Promise<unknown>>();

function inLifecycle<Result>(userId: string, work: () => Promise<Result>): Promise<Result> {
  const previous = cacheLifecycle.get(userId) ?? Promise.resolve();
  const run = previous.then(work, work);
  const settled = run.catch(() => undefined);
  cacheLifecycle.set(userId, settled);
  void settled.then(() => {
    if (cacheLifecycle.get(userId) === settled) {
      cacheLifecycle.delete(userId);
    }
  });
  return run;
}

/**
 * La caché persistida de `userId`, abierta (una sola vez: las llamadas siguientes devuelven la misma). Si la apertura falla se
 * olvida el intento y la siguiente llamada vuelve a probar. Lanza con un `userId` que no sirve para un nombre de fichero.
 */
export function openQueryCacheStore(userId: string): Promise<QueryCacheStoreHandle> {
  return inLifecycle(userId, () => {
    const existing = cacheHandles.get(userId);
    if (existing !== undefined) {
      return existing;
    }
    const opening = openEncryptedDatabase(userId, deps, CACHE_DATABASE_MIGRATIONS, 'cache').then(
      ({ db }) => createQueryCacheStore(db),
    );
    cacheHandles.set(userId, opening);
    opening.catch(() => {
      if (cacheHandles.get(userId) === opening) {
        cacheHandles.delete(userId);
      }
    });
    return opening;
  });
}

async function closeCache(userId: string): Promise<void> {
  const opening = cacheHandles.get(userId);
  if (opening === undefined) {
    return;
  }
  cacheHandles.delete(userId);
  // Una apertura que falló no deja nada abierto que cerrar.
  const handle = await opening.catch(() => null);
  await handle?.close();
}

/** Cierra y BORRA la caché de `userId` y su clave: al irse la cuenta no queda nada suyo en el dispositivo (CLAUDE.md, T2.12). */
export function deleteQueryCacheStore(userId: string): Promise<void> {
  return inLifecycle(userId, async () => {
    await closeCache(userId);
    await deleteEncryptedDatabase(userId, deps, 'cache');
  });
}
