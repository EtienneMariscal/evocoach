import { create } from 'zustand';

import {
  LOADING_SESSION,
  failedSession,
  resolveSession,
  type AuthSessionLike,
  type SessionState,
} from '../domain/session-state';

type SessionActions = {
  /** Registra lo que Supabase dice de la sesión. Solo notifica a la UI si algo relevante cambia. */
  applySession: (session: AuthSessionLike | null) => void;
  /**
   * La sesión guardada, leída al arrancar. Solo vale mientras se está cargando: si antes de que termine la lectura Supabase
   * ya ha avisado de algo (p. ej. un cierre de sesión), manda lo más reciente.
   */
  restoreSession: (session: AuthSessionLike | null) => void;
  /** La app no pudo arrancar; `reason` solo se enseña en desarrollo. */
  markFailed: (reason: string) => void;
};

export type SessionStore = SessionState & SessionActions;

/**
 * Estado mínimo de la sesión (plan §3.4: Zustand para sesión y preferencias de UI; todo lo demás es TanStack Query). Empieza
 * en `loading` hasta que `useSessionBootstrap` recibe la sesión restaurada.
 */
export const useSessionStore = create<SessionStore>()((set, get) => ({
  ...LOADING_SESSION,
  applySession: (session) => {
    const current = get();
    const next = resolveSession(current, session);
    if (next !== current) {
      set(next);
    }
  },
  restoreSession: (session) => {
    if (get().status === 'loading') {
      get().applySession(session);
    }
  },
  markFailed: (reason) => {
    set(failedSession(reason));
  },
}));
