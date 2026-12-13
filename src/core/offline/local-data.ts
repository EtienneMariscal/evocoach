import { z } from 'zod';

import { logger } from '@/core/logging';

import type { DatabaseKind, KeyStore } from './encrypted-database';

/**
 * Qué ficheros cifrados de cuentas hay en el dispositivo, y el barrido de los que ya no tienen dueño con sesión (T6.10, ADR 0002
 * «Actualización (T6.10)»). Sin módulos nativos: recibe el almacén de claves y lo que borra (`LocalDataSweepDeps`), así que se
 * prueba entero en Jest.
 *
 * Por qué hace falta un ÍNDICE: `expo-sqlite` y `expo-secure-store` no permiten listar lo que guardan, y el borrado de la caché de
 * una cuenta (T6.7) solo se pide cuando la app VE irse la cuenta. Si el proceso muere antes de acabarlo, o falla el borrado, el
 * fichero y su clave se quedaban para siempre. El índice recuerda qué se creó, para poder barrer lo que sobra al arrancar.
 */

/** Un fichero cifrado de una cuenta: su cola de escrituras (`outbox`) o su caché de consultas (`cache`). */
export type LocalDataFile = { readonly userId: string; readonly kind: DatabaseKind };

/** Dónde se guarda el índice en el almacén de claves (letras, números, `.`, `-` y `_`: lo que admite SecureStore). */
export const LOCAL_DATA_INDEX_KEY = 'evocoach.dbindex';

/**
 * Cuántos ficheros recuerda el índice (SecureStore avisa por encima de ~2 KB por valor): cada uno son unos 45 caracteres. Si se
 * pasa, se olvidan los más antiguos, que quedarían sin barrer; un dispositivo con tantas cuentas distintas no es el caso de uso.
 */
export const MAX_INDEXED_FILES = 40;

const FILE_PATTERN = /^(outbox|cache):[A-Za-z0-9_-]{1,64}$/;
const IndexSchema = z.array(z.string().regex(FILE_PATTERN));

const toToken = (file: LocalDataFile): string => `${file.kind}:${file.userId}`;

function fromToken(token: string): LocalDataFile {
  const separator = token.indexOf(':');
  return {
    kind: token.slice(0, separator) as DatabaseKind,
    userId: token.slice(separator + 1),
  };
}

/** El índice de ficheros de cuentas. Cada operación espera a la anterior: leer, cambiar y escribir no se pisan entre sí. */
export type LocalDataIndex = {
  list(): Promise<LocalDataFile[]>;
  /** Apunta que existe (o puede existir) este fichero. Apuntar dos veces el mismo no lo duplica. */
  add(file: LocalDataFile): Promise<void>;
  /** Apunta que ya no existe. Quitar uno que no está no hace nada. */
  remove(file: LocalDataFile): Promise<void>;
};

export function createLocalDataIndex(keys: KeyStore): LocalDataIndex {
  let queue: Promise<unknown> = Promise.resolve();

  /** Una operación detrás de la anterior; un fallo suyo no frena a las siguientes. */
  function serial<Result>(work: () => Promise<Result>): Promise<Result> {
    const run = queue.then(work, work);
    queue = run.catch(() => undefined);
    return run;
  }

  async function read(): Promise<string[]> {
    const raw = await keys.get(LOCAL_DATA_INDEX_KEY);
    if (raw === null) {
      return [];
    }
    try {
      return IndexSchema.parse(JSON.parse(raw));
    } catch {
      // Un índice ilegible se empieza de nuevo: lo único que se pierde es el barrido de lo que apuntaba.
      logger.warn('local_data.index_invalid');
      return [];
    }
  }

  const write = (tokens: string[]): Promise<void> =>
    tokens.length === 0
      ? keys.remove(LOCAL_DATA_INDEX_KEY)
      : keys.set(LOCAL_DATA_INDEX_KEY, JSON.stringify(tokens));

  return {
    list: () => serial(async () => (await read()).map(fromToken)),
    add: (file) =>
      serial(async () => {
        const token = toToken(file);
        const tokens = await read();
        if (tokens.includes(token)) {
          return;
        }
        await write([...tokens, token].slice(-MAX_INDEXED_FILES));
      }),
    remove: (file) =>
      serial(async () => {
        const token = toToken(file);
        const tokens = await read();
        if (tokens.includes(token)) {
          await write(tokens.filter((other) => other !== token));
        }
      }),
  };
}

/** Lo que el barrido necesita hacer con los ficheros (en la app lo da `native.ts`). */
export type LocalDataSweepDeps = {
  readonly index: LocalDataIndex;
  /**
   * Borra la caché de consultas de la cuenta, con su clave. Da `true` si la borró (borrar una que ya no está no es un error) y
   * `false` si se conserva porque alguien la tiene abierta (una sesión que acaba de empezar).
   */
  deleteCache(userId: string): Promise<boolean>;
  /**
   * Borra la cola de la cuenta, con su clave, SOLO si no le queda ninguna escritura (tras purgar las rechazadas de más de 30
   * días). Da `true` si la borró y `false` si se conserva porque guarda escrituras sin enviar o rechazadas, o porque alguien la
   * tiene abierta.
   */
  deleteOutboxIfEmpty(userId: string): Promise<boolean>;
};

export type LocalDataSweepResult = {
  /** Ficheros borrados. */
  readonly deleted: number;
  /** Ficheros conservados: colas que aún guardan escrituras de su cuenta, o ficheros que una sesión nueva ya tiene abiertos. */
  readonly kept: number;
  /** Ficheros que no se pudieron comprobar o borrar: se vuelve a intentar en el próximo arranque. */
  readonly failed: number;
};

/**
 * Barre lo que quedó en el dispositivo de cuentas que ya no tienen sesión (T6.10): las cachés de consultas, que son desechables, se
 * borran siempre; las colas de escrituras solo si están vacías, porque lo que guardan es de la persona (una sesión caducada con
 * registros sin enviar los conserva hasta que vuelva a iniciar sesión). Nunca toca los ficheros de la cuenta que tiene sesión AHORA:
 * `currentUserId` se pregunta antes de cada fichero (no una vez al empezar), porque alguien puede iniciar sesión mientras se barre.
 * Se ejecuta UNA vez al arrancar, antes de que ninguna sesión de sincronización de otra cuenta haya abierto sus ficheros: así no puede
 * coincidir con una sesión que se está cerrando. Nunca lanza: lo que no se puede borrar se registra (sin cuenta ni contenido) y se
 * reintenta la próxima vez.
 */
export async function sweepLocalData(
  currentUserId: () => string | null,
  deps: LocalDataSweepDeps,
): Promise<LocalDataSweepResult> {
  let deleted = 0;
  let kept = 0;
  let failed = 0;
  let files: LocalDataFile[];
  try {
    files = await deps.index.list();
  } catch (error) {
    logger.warn('local_data.sweep_failed', error);
    return { deleted, kept, failed: 1 };
  }
  for (const file of files) {
    if (file.userId === currentUserId()) {
      continue;
    }
    try {
      const removed =
        file.kind === 'cache'
          ? await deps.deleteCache(file.userId)
          : await deps.deleteOutboxIfEmpty(file.userId);
      if (!removed) {
        kept += 1;
        continue;
      }
      await deps.index.remove(file);
      deleted += 1;
    } catch (error) {
      failed += 1;
      logger.warn('local_data.sweep_failed', error, { reason: file.kind });
    }
  }
  if (deleted > 0) {
    logger.info('local_data.swept', { count: deleted });
  }
  if (kept > 0) {
    logger.info('local_data.kept', { count: kept });
  }
  return { deleted, kept, failed };
}
