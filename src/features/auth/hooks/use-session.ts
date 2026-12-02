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

/** Por qué no arrancó la app (solo para enseñarlo en desarrollo), o `null`. */
export function useBootFailureReason(): string | null {
  return useSessionStore((state) => (state.status === 'failed' ? state.reason : null));
}
