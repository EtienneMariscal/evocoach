import type { AppSupabaseClient } from '@/core/supabase';

import type { AuthSessionLike } from '../domain/session-state';

export type SessionListener = (session: AuthSessionLike | null) => void;

/** El evento con el que Supabase informa de la sesión restaurada al suscribirse. */
const INITIAL_SESSION = 'INITIAL_SESSION';

/**
 * Avisa de cada cambio de la sesión DESPUÉS del arranque: inicio, cierre, renovación y caducidad definitiva. No avisa de
 * `INITIAL_SESSION`: Supabase solo lo emite tras intentar renovar un token caducado (hasta ~30 s sin red) y, si falla, lo
 * emite como «sin sesión» aunque la sesión guardada siga ahí. La sesión inicial sale de `readPersistedSession`, sin red.
 *
 * El aviso es síncrono a propósito: dentro de este callback no se puede esperar a otra llamada de `supabase-js` (se
 * bloquearía con el candado interno de la autenticación). Devuelve la función que cancela la suscripción.
 */
export function subscribeToSession(
  client: AppSupabaseClient,
  listener: SessionListener,
): () => void {
  const { data } = client.auth.onAuthStateChange((event, session) => {
    if (event !== INITIAL_SESSION) {
      listener(session);
    }
  });
  return () => data.subscription.unsubscribe();
}
