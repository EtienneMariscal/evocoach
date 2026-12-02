import type { AppSupabaseClient } from '@/core/supabase';

type AuthListener = (event: string, session: unknown) => void;

export type FakeAuthClient = {
  client: AppSupabaseClient;
  /** Emite un evento de autenticación a quien esté suscrito (envolver en `act`). */
  emit: (event: string, session: unknown) => void;
  /** Cuántas suscripciones hay vivas. */
  subscribers: () => number;
};

/** Un cliente de Supabase mínimo: solo `auth.onAuthStateChange`, que es lo que usa el arranque de la sesión. */
export function createFakeAuthClient(): FakeAuthClient {
  const listeners = new Set<AuthListener>();
  const client = {
    auth: {
      onAuthStateChange: (listener: AuthListener) => {
        listeners.add(listener);
        return { data: { subscription: { unsubscribe: () => listeners.delete(listener) } } };
      },
    },
  } as unknown as AppSupabaseClient;

  return {
    client,
    emit: (event, session) => {
      listeners.forEach((listener) => listener(event, session));
    },
    subscribers: () => listeners.size,
  };
}

/** Una sesión con la forma que usa la app (más tokens, para comprobar que no se guardan). */
export function fakeAuthSession(id: string, email: string | null = 'ana@example.com') {
  return {
    access_token: `access-${id}`,
    refresh_token: `refresh-${id}`,
    expires_at: 4_000_000_000,
    token_type: 'bearer',
    user: { id, email: email ?? undefined },
  };
}
