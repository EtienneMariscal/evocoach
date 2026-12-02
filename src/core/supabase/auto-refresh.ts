import { AppState } from 'react-native';

import type { AppSupabaseClient } from './client';

type AppStateLike = Pick<typeof AppState, 'currentState' | 'addEventListener'>;

/**
 * Renueva el token solo con la app en primer plano: en segundo plano el temporizador de `supabase-js` seguiría pidiendo
 * renovaciones y gastando batería sin que nadie lo use. Al volver a primer plano se renueva si hace falta. Se registra UNA
 * sola vez (el arranque de la sesión, T2.5) y devuelve la función que lo desregistra.
 */
let unregisterPrevious: (() => void) | undefined;

export function registerAuthAutoRefresh(
  client: AppSupabaseClient,
  appState: AppStateLike = AppState,
): () => void {
  // Idempotente: un segundo registro (remonte del layout, Fast Refresh) sustituye al primero en vez de apilar listeners.
  unregisterPrevious?.();
  // `currentState` puede ser `null`/`undefined` al arrancar (antes de que el sistema lo informe): se trata como primer plano.
  const apply = (state: string | null | undefined) => {
    if (state === undefined || state === null || state === 'active') {
      void client.auth.startAutoRefresh();
    } else {
      void client.auth.stopAutoRefresh();
    }
  };
  apply(appState.currentState);
  const subscription = appState.addEventListener('change', apply);
  const unregister = () => {
    subscription.remove();
    if (unregisterPrevious === unregister) {
      unregisterPrevious = undefined;
    }
  };
  unregisterPrevious = unregister;
  return unregister;
}
