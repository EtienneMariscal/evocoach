import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';

import { logger } from '@/core/logging';
import { getActiveSyncSession, subscribeActiveSyncSession, type SyncSession } from '@/core/offline';
import { useSessionUser } from '@/features/auth';

/**
 * Sigue algo que se lee de la cola de la sesión de sincronización de la cuenta (T6.9) y lo da al día: `read(session)` se vuelve a
 * llamar al montarse, cada vez que la cola cambia (`repository.subscribe`) y cada vez que cambia la fase del motor
 * (`engine.subscribe`). Si la sesión se abre, se cierra o la sustituye otra (`subscribeActiveSyncSession`), pasa a seguir la nueva.
 * Da `null` mientras no hay nada que enseñar: no hay cuenta, la sesión aún se abre (o se cerró) o aún no se ha leído.
 *   - `read` y `same` tienen que ser estables (funciones del módulo, no creadas en cada pintado), o se volvería a suscribir cada vez.
 *   - Si una lectura llega después de otra más reciente, se descarta: manda siempre la última que se pidió.
 *   - `same` evita pintar de nuevo cuando lo leído no ha cambiado (la cola avisa por cada fila durante una tanda).
 *   - Un fallo al leer se registra y deja lo último que se enseñó: la cola no se puede inventar.
 *   - Lo leído se guarda JUNTO a la sesión de la que salió: con otra sesión (otra cuenta, o la misma ya cerrada) no se enseña.
 */
export function useQueueValue<Value>(
  read: (session: SyncSession) => Promise<Value>,
  same: (a: Value, b: Value) => boolean = Object.is,
): Value | null {
  const userId = useSessionUser()?.id;
  const session = useSyncExternalStore(
    subscribeActiveSyncSession,
    useCallback(() => (userId === undefined ? null : getActiveSyncSession(userId)), [userId]),
  );
  const [lastRead, setLastRead] = useState<{ session: SyncSession; value: Value } | null>(null);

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
  }, [session, read, same]);

  return lastRead !== null && lastRead.session === session ? lastRead.value : null;
}
