import { useEffect } from 'react';

import { logger } from '@/core/logging';
import { getSupabase, registerAuthAutoRefresh, type AppSupabaseClient } from '@/core/supabase';

import { readPersistedSession } from '../data/persisted-session';
import { subscribeToSession } from '../data/session-source';
import { useSessionStore } from './session-store';

/**
 * Arranque de la sesión: crea el cliente de Supabase, activa la renovación del token (solo en primer plano), se suscribe a
 * los cambios de la sesión y lee la sesión guardada en el almacenamiento cifrado, que saca a la app de `loading`. Esa lectura
 * no necesita red, así que la app abre al instante también sin conexión. Se usa UNA vez, en la puerta de arranque
 * (`SessionGate`). Si el cliente no se puede crear (entorno mal configurado), la sesión pasa a `failed` en vez de tirar la app.
 */
export function useSessionBootstrap(): void {
  useEffect(() => {
    const { applySession, restoreSession, markFailed } = useSessionStore.getState();

    let client: AppSupabaseClient;
    try {
      client = getSupabase();
    } catch (error) {
      logger.error('boot.supabase_client_failed', error);
      markFailed(error instanceof Error ? error.message : 'Error desconocido al crear el cliente');
      return undefined;
    }

    let active = true;
    const stopRefresh = registerAuthAutoRefresh(client);
    const stopListening = subscribeToSession(client, applySession);
    void readPersistedSession().then((session) => {
      if (active) {
        restoreSession(session);
      }
    });
    return () => {
      active = false;
      stopListening();
      stopRefresh();
    };
  }, []);
}
