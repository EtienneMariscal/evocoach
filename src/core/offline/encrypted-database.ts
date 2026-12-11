import { migrateDatabase } from './database-schema';
import { wrapConnection, type SqlDatabase, type SqliteConnection } from './sql-database';

/**
 * La base SQLite local de un usuario, cifrada con SQLCipher y con la clave en `expo-secure-store` (ADR 0009). Este fichero es el
 * ÚNICO camino hacia la base: no importa ningún módulo nativo, recibe lo que necesita (`EncryptedDatabaseDeps`) y así se prueba
 * en Jest con un SQLite simulado; `native.ts` lo une con `expo-sqlite`, `expo-secure-store` y `expo-crypto`.
 */

/** Dónde se guarda la clave de cada base (en `expo-secure-store` en la app). */
export type KeyStore = {
  get(name: string): Promise<string | null>;
  set(name: string, value: string): Promise<void>;
  remove(name: string): Promise<void>;
};

/** Lo que se usa del módulo `expo-sqlite`. */
export type SqliteModule = {
  openDatabaseAsync(name: string): Promise<SqliteConnection>;
  deleteDatabaseAsync(name: string): Promise<void>;
};

export type EncryptedDatabaseDeps = {
  sqlite: SqliteModule;
  keys: KeyStore;
  /** Bytes aleatorios CRIPTOGRÁFICOS y asíncronos (`getRandomBytesAsync`: la variante síncrona cae a `Math.random` al depurar). */
  randomBytes(count: number): Promise<Uint8Array>;
};

export type OpenedDatabase = {
  db: SqlDatabase;
  /**
   * `true` si hubo que borrar la base y empezar otra porque no se podía abrir (la clave se perdió o ya no sirve): lo que había
   * sin sincronizar se ha perdido y la interfaz debe avisar (T6.10).
   */
  recreated: boolean;
};

const KEY_BYTES = 32;
const KEY_PATTERN = /^[0-9a-f]{64}$/;
/** Lo que vale en el nombre del fichero y en el de la clave de SecureStore (letras, números, `.`, `-` y `_`): un UUID. */
const USER_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
const NOT_A_DATABASE = /file is not a database|error code 26|SQLITE_NOTADB/i;
const NOT_FOUND = /not found/i;

/**
 * Las dos bases que tiene cada usuario (ADR 0002, «Actualización (T6.7)»): la de la cola de escrituras (`outbox`, valiosa: lo que
 * aún no se ha enviado) y la de la caché de consultas (`cache`, desechable: se puede borrar y volver a leer del servidor). Van en
 * ficheros y con claves distintos para que lo desechable nunca ponga en riesgo lo valioso (una caché corrupta o una clave perdida
 * no toca la cola) y para que un volcado grande de la caché no espere a la cola.
 */
export type DatabaseKind = 'outbox' | 'cache';

// Los nombres de la caché llevan un `.` que un `userId` no puede tener (ver `USER_ID_PATTERN`): ningún usuario puede hacer que su
// base de la cola se llame como la caché de otro.
export function databaseName(userId: string, kind: DatabaseKind = 'outbox'): string {
  assertUserId(userId);
  return kind === 'cache' ? `evocoach-cache.${userId}.db` : `evocoach-${userId}.db`;
}

export function keyName(userId: string, kind: DatabaseKind = 'outbox'): string {
  assertUserId(userId);
  return kind === 'cache' ? `evocoach.dbkey.cache.${userId}` : `evocoach.dbkey.${userId}`;
}

function assertUserId(userId: string): void {
  if (!USER_ID_PATTERN.test(userId)) {
    throw new RangeError('encrypted-database: the user id cannot be used in a file name');
  }
}

function messageOf(error: unknown): string {
  return typeof error === 'object' && error !== null && 'message' in error
    ? String(error.message)
    : '';
}

const toHex = (bytes: Uint8Array): string =>
  Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');

async function newKey(deps: EncryptedDatabaseDeps): Promise<string> {
  const bytes = await deps.randomBytes(KEY_BYTES);
  if (bytes.length !== KEY_BYTES) {
    throw new RangeError(
      'encrypted-database: the random source returned the wrong number of bytes',
    );
  }
  return toHex(bytes);
}

async function closeQuietly(connection: SqliteConnection): Promise<void> {
  try {
    await connection.closeAsync();
  } catch {
    // Ya se está fallando por otra cosa: cerrar mal no debe taparla.
  }
}

/** Borra los ficheros de la base. `false` si no existía (para `expo-sqlite`, un fallo «not found»); otro fallo se propaga. */
async function deleteDatabase(deps: EncryptedDatabaseDeps, name: string): Promise<boolean> {
  try {
    await deps.sqlite.deleteDatabaseAsync(name);
    return true;
  } catch (error) {
    if (NOT_FOUND.test(messageOf(error))) {
      return false;
    }
    throw error;
  }
}

/**
 * Abre la base con la clave. Falla CERRADO: sin SQLCipher en el binario, `PRAGMA key` no da error y la base quedaría sin cifrar,
 * así que antes de dar la clave se comprueba `PRAGMA cipher_version` (solo devuelve fila con SQLCipher) y, si no, no se escribe
 * nada. Después una consulta valida la clave. Devuelve `null` si la clave no abre el fichero (`file is not a database`).
 */
async function openWithKey(
  deps: EncryptedDatabaseDeps,
  name: string,
  key: string,
): Promise<SqliteConnection | null> {
  const connection = await deps.sqlite.openDatabaseAsync(name);
  try {
    const cipher = await connection.getAllAsync<unknown>('PRAGMA cipher_version', []);
    if (cipher.length === 0) {
      throw new Error('encrypted-database: this build of SQLite has no SQLCipher');
    }
    // `key` son siempre 64 hexadecimales: o pasó `KEY_PATTERN` o la acaba de generar `newKey`. Nada más entra en este SQL.
    await connection.execAsync(`PRAGMA key = "x'${key}'"`);
    await connection.getAllAsync<unknown>('select count(*) as n from sqlite_master', []);
    await connection.execAsync('PRAGMA journal_mode = WAL');
    return connection;
  } catch (error) {
    await closeQuietly(connection);
    if (NOT_A_DATABASE.test(messageOf(error))) {
      return null;
    }
    throw error;
  }
}

/**
 * Abre (y crea si hace falta) la base cifrada de `userId` (la de la cola por defecto; ver `DatabaseKind`), con su esquema al día.
 *
 *   - Sin clave guardada, o con una que no tiene el formato: si hay un fichero no se puede leer, así que se borra (ADR 0009,
 *     punto 4), y se crea una clave nueva.
 *   - Con clave que no abre el fichero: se borra la base y se empieza otra con una clave nueva.
 *   - Un fallo al migrar (una base de una versión más nueva, un paso roto) NO borra nada: se cierra y se propaga.
 */
export async function openEncryptedDatabase(
  userId: string,
  deps: EncryptedDatabaseDeps,
  migrations?: readonly string[],
  kind: DatabaseKind = 'outbox',
): Promise<OpenedDatabase> {
  const name = databaseName(userId, kind);
  const keyId = keyName(userId, kind);
  let recreated = false;

  let key = await deps.keys.get(keyId);
  if (key === null || !KEY_PATTERN.test(key)) {
    recreated = await deleteDatabase(deps, name);
    key = await newKey(deps);
    await deps.keys.set(keyId, key);
  }

  let connection = await openWithKey(deps, name, key);
  if (connection === null) {
    await deleteDatabase(deps, name);
    recreated = true;
    key = await newKey(deps);
    await deps.keys.set(keyId, key);
    connection = await openWithKey(deps, name, key);
    if (connection === null) {
      throw new Error('encrypted-database: a new database could not be opened with a new key');
    }
  }

  const db = wrapConnection(connection);
  try {
    await migrateDatabase(db, migrations);
  } catch (error) {
    await closeQuietly(connection);
    throw error;
  }
  return { db, recreated };
}

/**
 * Borra la base de `userId` y su clave (cerrar sesión descartando lo pendiente, borrar la cuenta: ADR 0009, punto 6). La base
 * debe estar CERRADA: `expo-sqlite` no borra una conexión abierta.
 */
export async function deleteEncryptedDatabase(
  userId: string,
  deps: EncryptedDatabaseDeps,
  kind: DatabaseKind = 'outbox',
): Promise<void> {
  await deleteDatabase(deps, databaseName(userId, kind));
  await deps.keys.remove(keyName(userId, kind));
}
