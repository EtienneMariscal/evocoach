import type { SessionStatus, SessionUser } from '../domain/session-state';
import { useSessionStore } from './session-store';

/** `loading`, `signed-out`, `signed-in` o `failed`. Solo vuelve a pintar quien lo usa cuando cambia el estado. */
export function useSessionStatus(): SessionStatus {
  return useSessionStore((state) => state.status);
}

/** La persona con sesión, o `null`. */
export function useSessionUser(): SessionUser | null {
  return useSessionStore((state) => state.user);
}

/**
 * Quién tiene la sesión en este instante, fuera de React. Para comprobar que quien pidió algo sigue siendo quien tiene la sesión cuando se
 * ejecuta más tarde («Reintentar» de un aviso, una confirmación abierta); para pintar, `useSessionUser`.
 */
export function getSessionUser(): SessionUser | null {
  return useSessionStore.getState().user;
}

/** Por qué no arrancó la app (solo para enseñarlo en desarrollo), o `null`. */
export function useBootFailureReason(): string | null {
  return useSessionStore((state) => (state.status === 'failed' ? state.reason : null));
}
