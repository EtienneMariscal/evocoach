/**
 * Estado de la sesión que ve la app. TypeScript puro: no conoce Supabase ni React. Lo que se guarda es lo mínimo que hace
 * falta para decidir a dónde va la persona (quién es) y NO los tokens: esos viven solo dentro del cliente de Supabase y de
 * su almacenamiento cifrado.
 *
 *   loading     arrancando: aún no se sabe si hay sesión (la pantalla de carga nativa sigue puesta)
 *   signed-out  no hay sesión
 *   signed-in   hay sesión
 *   failed      la app no pudo arrancar (falta o es incorrecta su configuración); nada de esto contiene valores secretos
 */
export type SessionUser = {
  readonly id: string;
  readonly email: string | null;
};

export type SessionState =
  | { readonly status: 'loading'; readonly user: null }
  | { readonly status: 'signed-out'; readonly user: null }
  | { readonly status: 'signed-in'; readonly user: SessionUser }
  | { readonly status: 'failed'; readonly user: null; readonly reason: string };

export type SessionStatus = SessionState['status'];

/** Lo único que se lee de una sesión de Supabase (la `Session` real la cumple de forma estructural). */
export type AuthSessionLike = {
  readonly user: { readonly id: string; readonly email?: string | null | undefined };
};

export const LOADING_SESSION: SessionState = { status: 'loading', user: null };
export const SIGNED_OUT_SESSION: SessionState = { status: 'signed-out', user: null };

export function failedSession(reason: string): SessionState {
  return { status: 'failed', user: null, reason };
}

/**
 * El estado que resulta de que Supabase informe de una sesión (o de que no haya ninguna). Si no cambia nada que le importe
 * a la app (p. ej. la renovación periódica del token), devuelve el MISMO objeto `current`: así nadie se vuelve a pintar.
 */
export function resolveSession(
  current: SessionState,
  session: AuthSessionLike | null,
): SessionState {
  if (session === null) {
    return current.status === 'signed-out' ? current : SIGNED_OUT_SESSION;
  }
  const user: SessionUser = { id: session.user.id, email: session.user.email ?? null };
  if (
    current.status === 'signed-in' &&
    current.user.id === user.id &&
    current.user.email === user.email
  ) {
    return current;
  }
  return { status: 'signed-in', user };
}
