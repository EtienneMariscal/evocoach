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
