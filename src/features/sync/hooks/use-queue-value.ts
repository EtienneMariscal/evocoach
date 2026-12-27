import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';

import { logger } from '@/core/logging';
import {
  getActiveSyncSession,
  hasSyncSessionOpenFailed,
  reopenSyncSession,
  subscribeActiveSyncSession,
  type SyncSession,
} from '@/core/offline';
import { useSessionUser } from '@/features/auth';

export type QueueReading<Value> = {
  /** Lo leído, o `null` mientras no hay nada que enseñar: no hay cuenta, la sesión aún se abre (o se cerró) o aún no se ha leído. */
  readonly value: Value | null;
  /** No hay nada que enseñar porque FALLÓ: la base del dispositivo no se pudo abrir, o la cola no se pudo leer. */
  readonly failed: boolean;
  /** Vuelve a intentar lo que falló (abrir la base o leer la cola). */
  readonly retry: () => void;
};

/**
 * Sigue algo que se lee de la cola de la sesión de sincronización de la cuenta (T6.9) y lo da al día: `read(session)` se vuelve a
 * llamar al montarse, cada vez que la cola cambia (`repository.subscribe`) y cada vez que cambia la fase del motor
 * (`engine.subscribe`). Si la sesión se abre, se cierra o la sustituye otra (`subscribeActiveSyncSession`), pasa a seguir la nueva.
 *   - `read` y `same` tienen que ser estables (funciones del módulo, no creadas en cada pintado), o se volvería a suscribir cada vez.
 *   - Si una lectura llega después de otra más reciente, se descarta: manda siempre la última que se pidió.
 *   - `same` evita pintar de nuevo cuando lo leído no ha cambiado (la cola avisa por cada fila durante una tanda).
 *   - Un fallo al leer se registra y deja lo último que se enseñó: la cola no se puede inventar. Si aún no se había leído nada, `failed`.
 *   - Lo leído se guarda JUNTO a la sesión de la que salió: con otra sesión (otra cuenta, o la misma ya cerrada) no se enseña.
 */
export function useQueueReading<Value>(
  read: (session: SyncSession) => Promise<Value>,
  same: (a: Value, b: Value) => boolean = Object.is,
): QueueReading<Value> {
  const userId = useSessionUser()?.id;
  const session = useSyncExternalStore(
    subscribeActiveSyncSession,
    useCallback(() => (userId === undefined ? null : getActiveSyncSession(userId)), [userId]),
  );
  const openFailed = useSyncExternalStore(
    subscribeActiveSyncSession,
    useCallback(() => userId !== undefined && hasSyncSessionOpenFailed(userId), [userId]),
  );
  const [lastRead, setLastRead] = useState<{ session: SyncSession; value: Value } | null>(null);
  /** La sesión cuya cola no se ha podido leer. Solo cuenta mientras no se haya leído nada de ella (`failed`). */
  const [unreadable, setUnreadable] = useState<SyncSession | null>(null);
  /** Cambia cuando la persona pide leer otra vez. */
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (session === null) {
      return undefined;
    }
    let disposed = false;
    let latest = 0;
    const refresh = (): void => {
      latest += 1;
      const mine = latest;
      read(session).then(
        (next) => {
          if (disposed || mine !== latest) {
            return;
          }
          setLastRead((current) =>
            current !== null && current.session === session && same(current.value, next)
              ? current
              : { session, value: next },
          );
        },
        (error: unknown) => {
          logger.warn('sync.queue_read_failed', error);
          if (!disposed && mine === latest) {
            setUnreadable(session);
          }
        },
      );
    };
    refresh();
    const stopQueue = session.repository.subscribe(refresh);
    const stopEngine = session.engine.subscribe(refresh);
    return () => {
      disposed = true;
      stopQueue();
      stopEngine();
    };
  }, [session, read, same, attempt]);

  const retry = useCallback(() => {
    if (userId === undefined) {
      return;
    }
    if (session === null) {
      void reopenSyncSession(userId);
      return;
    }
    setUnreadable(null);
    setAttempt((count) => count + 1);
  }, [userId, session]);

  const value = lastRead !== null && lastRead.session === session ? lastRead.value : null;
  const failed =
    value === null &&
    (session === null ? openFailed : unreadable !== null && unreadable === session);
  return { value, failed, retry };
}

/** Lo mismo, para quien solo necesita lo leído (o `null`). */
export function useQueueValue<Value>(
  read: (session: SyncSession) => Promise<Value>,
  same?: (a: Value, b: Value) => boolean,
): Value | null {
  return useQueueReading(read, same).value;
}
