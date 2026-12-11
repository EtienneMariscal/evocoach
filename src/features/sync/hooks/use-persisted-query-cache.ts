import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { readAppVersion } from '@/core/config';
import { logger } from '@/core/logging';
import { deleteQueryCacheStore, openQueryCacheStore } from '@/core/offline/runtime';
import {
  loadQueryCache,
  queryCacheBuster,
  startQueryCachePersistence,
  type QueryCachePersistence,
} from '@/core/query';
import { useSessionUser } from '@/features/auth';

/**
 * Lo más que se espera a leer la caché del disco antes de pintar la app (como el tema, T2.12): el disco no debe dejar la pantalla en
 * blanco. Pasado el tiempo se pinta sin ella y, si llega más tarde, se restaura igualmente (nunca pisa un dato más reciente).
 */
export const QUERY_CACHE_RESTORE_TIMEOUT_MS = 3000;

/**
 * Mantiene la caché de consultas de la cuenta con sesión en su base cifrada del dispositivo (T6.7, ADR 0002): la RESTAURA al
 * entrar (con la cuenta ya conocida, antes de que las pantallas pidan nada), la GUARDA mientras la app trabaja (como mucho una vez
 * por segundo, y al irse a segundo plano) y la BORRA, con su clave, cuando la cuenta se va (cerrar sesión, caducar, cambiar de
 * cuenta): lo que leyó una persona no queda en el móvil para la siguiente (CLAUDE.md, T2.12), igual que `useClearQueriesOnAccountChange`
 * hace con la memoria. Desmontarse sin irse la cuenta solo deja de guardar: el fichero queda abierto hasta que la app termina (el
 * efecto siguiente, o un montaje nuevo, lo reutiliza; cerrarlo aquí podría cerrarle la base que acaba de abrir otro).
 *
 * Devuelve el id de la cuenta cuya restauración ya terminó (bien, mal o por tiempo), o `null` mientras tanto. Un fallo del almacén
 * (el móvil sin SQLCipher, el disco lleno) se registra y la app sigue sin caché en disco: leer del servidor es siempre posible.
 */
export function usePersistedQueryCache(): string | null {
  const queryClient = useQueryClient();
  const userId = useSessionUser()?.id;
  const [settledFor, setSettledFor] = useState<string | null>(null);

  useEffect(() => {
    if (userId === undefined) {
      return undefined;
    }
    let cancelled = false;
    let persistence: QueryCachePersistence | null = null;
    const scope = { userId, buster: queryCacheBuster(readAppVersion()) };
    const timeout = setTimeout(() => {
      if (!cancelled) {
        setSettledFor(userId);
      }
    }, QUERY_CACHE_RESTORE_TIMEOUT_MS);

    void (async () => {
      try {
        const store = await openQueryCacheStore(userId);
        if (cancelled) {
          return;
        }
        await loadQueryCache(queryClient, store, scope, { isCancelled: () => cancelled });
        if (cancelled) {
          return;
        }
        // Después de restaurar: antes, un cambio guardaría una caché a medias encima del volcado que aún no se ha leído.
        persistence = startQueryCachePersistence(queryClient, store, scope);
      } catch (error) {
        logger.warn('query_cache.start_failed', error);
      } finally {
        clearTimeout(timeout);
        if (!cancelled) {
          setSettledFor(userId);
        }
      }
    })();

    // Un móvil que pasa a segundo plano puede matarlo el sistema sin avisar: lo pendiente se escribe ya.
    const appState = AppState.addEventListener('change', (state) => {
      if (state !== 'active') {
        void persistence?.flush();
      }
    });

    return () => {
      cancelled = true;
      clearTimeout(timeout);
      appState.remove();
      // La escritura que estuviera en curso acaba sola (el almacén serializa sus operaciones, también el borrado de la cuenta que se va).
      void persistence?.stop();
    };
  }, [userId, queryClient]);

  // Va DESPUÉS del efecto de arriba: el cierre de la cuenta que se va ya está en la cola cuando se pide su borrado.
  const previousUserId = useRef(userId);
  useEffect(() => {
    const left = previousUserId.current;
    previousUserId.current = userId;
    if (left !== undefined && left !== userId) {
      deleteQueryCacheStore(left).catch((error: unknown) => {
        logger.warn('query_cache.delete_failed', error);
      });
    }
  }, [userId]);

  return settledFor;
}
