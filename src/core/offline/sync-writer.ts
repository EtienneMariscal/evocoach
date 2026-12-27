import { AppError } from '@/core/errors';
import { logger } from '@/core/logging';

import { nextEntryId } from './entry-id';
import type { SyncSession } from './sync-session';
import { toNewEntry, type SyncWrite } from './sync-writes';

/**
 * La sesión de sincronización en marcha, que es a quien escriben los repositorios (T6.6, ADR 0002). Es un valor del módulo, como el
 * cliente de Supabase (`getSupabase`): los repositorios no son componentes y no pueden pedirla por React. La monta quien la
 * arranca (`SyncHost`, `features/sync`) y la retira al irse la cuenta.
 */
let active: SyncSession | null = null;
/** La cuenta cuya sesión no se ha podido abrir la última vez que se intentó, o `null`. */
let openFailedFor: string | null = null;

const activeListeners = new Set<() => void>();
function notifyActiveChanged(): void {
  for (const listener of activeListeners) {
    try {
      listener();
    } catch (error) {
      logger.warn('sync.active_listener_failed', error);
    }
  }
}

/** Fija (o, con `null`, retira) la sesión a la que escriben los repositorios. */
export function setActiveSyncSession(session: SyncSession | null): void {
  if (active === session) {
    return;
  }
  active = session;
  if (session !== null) {
    openFailedFor = null;
  }
  notifyActiveChanged();
}

/**
 * Retira `session` si SIGUE siendo la activa (la que arrancó otra cuenta o una sesión nueva no se toca): quien cierra una sesión no
 * debe dejar sin cola a la que la sustituyó.
 */
export function clearActiveSyncSession(session: SyncSession): void {
  if (active === session) {
    active = null;
    notifyActiveChanged();
  }
}

/**
 * La sesión activa de ESA cuenta, o `null` si no hay (aún abriéndose, cerrada o de otra cuenta). Solo mira: para escribir está
 * `enqueueSyncWrite`. Es lo que lee la insignia y la pantalla de pendientes (T6.9).
 */
export function getActiveSyncSession(userId: string): SyncSession | null {
  return active !== null && active.userId === userId ? active : null;
}

/**
 * Avisa cuando la sesión activa cambia (se abre, se cierra o la sustituye otra): quien enseña el estado de la cola no puede saber
 * por otra vía que la sesión acaba de abrirse, porque `SyncHost` la abre sin esperar a nadie. Avisa también cuando cambia que no se ha
 * podido abrir (`hasSyncSessionOpenFailed`). Devuelve la función que deja de avisar.
 */
export function subscribeActiveSyncSession(listener: () => void): () => void {
  activeListeners.add(listener);
  return () => {
    activeListeners.delete(listener);
  };
}

/** Quien sabe abrir la sesión de una cuenta (lo registra `SyncHost`): `open` comparte la apertura en curso o reintenta una fallida. */
export type SyncSessionOpener = {
  readonly userId: string;
  readonly open: () => Promise<void>;
};

let opener: SyncSessionOpener | null = null;

/** Fija (o, con `null`, retira) quien abre la sesión: lo que hace que una escritura espere la apertura o la reintente. */
export function setSyncSessionOpener(next: SyncSessionOpener | null): void {
  opener = next;
}

/** Retira `current` si SIGUE siendo el registrado (como `clearActiveSyncSession`). */
export function clearSyncSessionOpener(current: SyncSessionOpener): void {
  if (opener === current) {
    opener = null;
    setSyncSessionOpenFailed(null);
  }
}

/** Dice que la sesión de esa cuenta no se ha podido abrir, o que ya no consta ningún fallo (`null`). Lo llama quien la abre. */
export function setSyncSessionOpenFailed(userId: string | null): void {
  if (openFailedFor === userId) {
    return;
  }
  openFailedFor = userId;
  notifyActiveChanged();
}

/** ¿Falló la última apertura de la sesión de ESA cuenta? Es lo que distingue «aún se abre» de «no se ha podido abrir». */
export function hasSyncSessionOpenFailed(userId: string): boolean {
  return openFailedFor === userId;
}

/** Vuelve a intentar abrir la sesión de esa cuenta porque la persona lo pide: mientras tanto deja de constar como fallida. */
export async function reopenSyncSession(userId: string): Promise<void> {
  if (opener === null || opener.userId !== userId) {
    return;
  }
  setSyncSessionOpenFailed(null);
  await opener.open();
}

/** Lo máximo que una escritura espera a que la sesión se abra: pasado esto falla con `local_storage` en vez de quedarse colgada. */
export const SESSION_OPEN_WAIT_MS = 5_000;

/** La sesión de ESA cuenta: la activa o, si aún no hay (abriéndose, o la apertura falló), la que sale de esperar o reintentar. */
async function sessionFor(userId: string): Promise<SyncSession | null> {
  if (active !== null && active.userId === userId) {
    return active;
  }
  const current = opener;
  if (current === null || current.userId !== userId) {
    return null;
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, SESSION_OPEN_WAIT_MS);
  });
  try {
    await Promise.race([current.open().catch(() => undefined), timeout]);
  } finally {
    clearTimeout(timer);
  }
  return active !== null && active.userId === userId ? active : null;
}

/**
 * ¿Quedan escrituras de esa cuenta sin enviar (`pending` o `sending`) en su cola? Las `failed` no cuentan: ya no van a salir. Sin
 * sesión de esa cuenta, o si no se pueden contar, dice que no. Lo usan las pantallas que releen al recuperar el foco: releer
 * mientras queda algo por enviar trae el servidor SIN ello y pisa lo que la persona acaba de guardar (la cola, al vaciarse, ya relee
 * todo: `SyncHost`).
 */
export async function hasPendingSyncWrites(userId: string): Promise<boolean> {
  const session = active;
  if (session === null || session.userId !== userId) {
    return false;
  }
  try {
    const counts = await session.repository.counts();
    return counts.pending + counts.sending > 0;
  } catch (error) {
    logger.warn('sync.count_failed', error);
    return false;
  }
}

/**
 * Como `hasPendingSyncWrites`, para quien va a PISAR lo local con lo que dice el servidor (el prefetch del snapshot, T6.8): ante la
 * duda dice que SÍ. Espera a que la sesión de la cuenta termine de abrirse (como una escritura: hasta `SESSION_OPEN_WAIT_MS`) y, si
 * no hay sesión de esa cuenta o no se pueden contar las filas, no puede asegurar que no quede nada sin enviar (al arrancar, lo
 * optimista restaurado del disco puede ser de una escritura que aún no salió): `true`.
 */
export async function mayHavePendingSyncWrites(userId: string): Promise<boolean> {
  const session = await sessionFor(userId);
  if (session === null) {
    return true;
  }
  try {
    const counts = await session.repository.counts();
    return counts.pending + counts.sending > 0;
  } catch (error) {
    logger.warn('sync.count_failed', error);
    return true;
  }
}

/**
 * Guarda una escritura del cliente en su cola (en el dispositivo) y manda enviar. Resuelve cuando está GUARDADA, no cuando ha
 * llegado al servidor (sin red, espera): lo que la persona ve como «hecho» es lo guardado. Lanza `validation` si la escritura no
 * cumple su contrato (un fallo del código) y `local_storage` si no se pudo guardar: no hay sesión de sincronización de ESA cuenta
 * o la base falló. Si la sesión aún se está abriendo, ESPERA a que termine (hasta `SESSION_OPEN_WAIT_MS`); si la apertura había
 * fallado, la REINTENTA con esta escritura. En ningún fallo se manda nada al servidor.
 */
export async function enqueueSyncWrite(userId: string, write: SyncWrite): Promise<void> {
  const session = await sessionFor(userId);
  if (session === null) {
    throw new AppError('local_storage');
  }
  const entry = toNewEntry(userId, write, nextEntryId());
  try {
    await session.enqueue(entry);
  } catch (error) {
    logger.warn('sync.enqueue_failed', error);
    throw new AppError('local_storage');
  }
}
