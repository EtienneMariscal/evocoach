/** Los accesos a los datos de un cliente (T9.7, ADR 0092). TypeScript puro. */

/** Lo que abre un profesional y la app anota: la ficha, el seguimiento o un check-in. Las fotos las anota el servidor al darlas. */
export type ClientAccess = {
  readonly action: 'view_client' | 'view_measurements' | 'view_checkin';
  readonly clientId: string;
  /** Cuál, si es un check-in. */
  readonly checkinId?: string;
};

const ACCESS_ACTIONS = ['view_client', 'view_measurements', 'view_checkin', 'view_photo'] as const;

/** `other`: algo que esta versión de la app no conoce. Se enseña igual: callarlo sería esconder un acceso. */
export type AccessKind = (typeof ACCESS_ACTIONS)[number] | 'other';

export function accessKind(action: string): AccessKind {
  return ACCESS_ACTIONS.find((known) => known === action) ?? 'other';
}

/** Un acceso a los datos de la persona con sesión. */
export type AccessRecord = {
  readonly id: number;
  /** ISO 8601. */
  readonly at: string;
  readonly kind: AccessKind;
  /** `null` si la cuenta de quien accedió ya no existe. */
  readonly actorName: string | null;
};

/** Los que trae la lista (`my_access_logs`). Con más, los anteriores están en la copia de los datos (T9.6). */
export const ACCESS_LIST_LIMIT = 100;
