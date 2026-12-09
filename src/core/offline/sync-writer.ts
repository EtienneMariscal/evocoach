import { AppError } from '@/core/errors';
import { logger } from '@/core/logging';
import { uuidv7 } from '@/core/utils/uuid';

import type { SyncSession } from './sync-session';
import { toNewEntry, type SyncWrite } from './sync-writes';

/**
 * La sesión de sincronización en marcha, que es a quien escriben los repositorios (T6.6, ADR 0002). Es un valor del módulo, como el
 * cliente de Supabase (`getSupabase`): los repositorios no son componentes y no pueden pedirla por React. La monta quien la
 * arranca (`SyncHost`, `features/sync`) y la retira al irse la cuenta.
 */
let active: SyncSession | null = null;

/** Fija (o, con `null`, retira) la sesión a la que escriben los repositorios. */
export function setActiveSyncSession(session: SyncSession | null): void {
  active = session;
}

/**
 * Retira `session` si SIGUE siendo la activa (la que arrancó otra cuenta o una sesión nueva no se toca): quien cierra una sesión no
 * debe dejar sin cola a la que la sustituyó.
 */
export function clearActiveSyncSession(session: SyncSession): void {
  if (active === session) {
    active = null;
  }
}

/**
 * Guarda una escritura del cliente en su cola (en el dispositivo) y manda enviar. Resuelve cuando está GUARDADA, no cuando ha
 * llegado al servidor (sin red, espera): lo que la persona ve como «hecho» es lo guardado. Lanza `validation` si la escritura no
 * cumple su contrato (un fallo del código) y `local_storage` si no se pudo guardar: no hay sesión de sincronización de ESA cuenta
 * (aún abriéndose, o falló al abrir la base) o la base falló. En ninguno de los dos casos se manda nada al servidor.
 */
export async function enqueueSyncWrite(userId: string, write: SyncWrite): Promise<void> {
  const session = active;
  if (session === null || session.userId !== userId) {
    throw new AppError('local_storage');
  }
  const entry = toNewEntry(userId, write, uuidv7());
  try {
    await session.enqueue(entry);
  } catch (error) {
    logger.warn('sync.enqueue_failed', error);
    throw new AppError('local_storage');
  }
}
