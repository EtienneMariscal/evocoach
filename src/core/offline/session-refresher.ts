import { mapSupabaseError } from '@/core/errors';
import { logger } from '@/core/logging';

import type { SessionRefresh, SessionRefresher } from './sync-engine';

/** Lo único que se pide a la autenticación: renovar la sesión con su token de renovación. */
export type SessionRenewer = {
  refreshSession(): PromiseLike<{ data: { session: unknown }; error: unknown }>;
};

/**
 * El `refreshSession` del motor (T6.3): lo llama ante un 401. Renueva la sesión de Supabase y dice qué pasó:
 *   renewed  hay sesión válida otra vez: el motor reenvía ya
 *   expired  la renovación se rechazó (sesión revocada, caducada del todo o sin sesión): hay que iniciar sesión
 *   offline  no se pudo ni preguntar, o falló el servidor: no es culpa de la sesión, se reintenta más tarde
 * Un fallo desconocido cuenta como `offline` (esperar) y no como `expired` (pausar la cola y pedir una contraseña): pausar es lo
 * más caro para la persona. Nunca lanza. T6.10 lo completa (sesión que caduca sin perder la cola, cierre con pendientes).
 */
export function createSessionRefresher(auth: SessionRenewer): SessionRefresher {
  return async (): Promise<SessionRefresh> => {
    try {
      const { data, error } = await auth.refreshSession();
      if (error !== null && error !== undefined) {
        return mapSupabaseError(error).kind === 'auth' ? 'expired' : 'offline';
      }
      return data.session === null || data.session === undefined ? 'expired' : 'renewed';
    } catch (error) {
      logger.warn('sync.refresh_threw', error);
      return mapSupabaseError(error).kind === 'auth' ? 'expired' : 'offline';
    }
  };
}
