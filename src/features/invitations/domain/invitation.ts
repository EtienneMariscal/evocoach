/**
 * Las invitaciones del profesional (T3.1). Una invitación es un código de un solo uso con el que un cliente se vincula al
 * crear su cuenta (ADR 0016); la base de datos la crea y la revoca por RPC (migración 007). TypeScript puro.
 */

/** El estado que guarda la base de datos. `pending` puede estar ya caducada: nadie la marca hasta que un cron la limpie. */
export const INVITATION_RECORD_STATUSES = ['pending', 'redeemed', 'expired', 'revoked'] as const;
export type InvitationRecordStatus = (typeof INVITATION_RECORD_STATUSES)[number];

export type Invitation = {
  readonly id: string;
  /** 8 caracteres en base 32 de Crockford, sin I, L, O ni U (lo genera la base de datos). */
  readonly code: string;
  readonly status: InvitationRecordStatus;
  /** Instantes ISO-8601 en UTC. */
  readonly createdAt: string;
  readonly expiresAt: string;
  readonly redeemedAt: string | null;
};

/**
 * Lo que ve la persona:
 *   active    se puede usar y compartir
 *   expired   pasó su fecha sin canjearse
 *   redeemed  un cliente la canjeó
 *   revoked   la revocó el profesional
 */
export type InvitationState = 'active' | 'expired' | 'redeemed' | 'revoked';

/** El estado real de una invitación AHORA: una `pending` cuya fecha ya pasó está caducada aunque la fila lo ignore. */
export function invitationState(invitation: Invitation, now: Date): InvitationState {
  switch (invitation.status) {
    case 'redeemed':
      return 'redeemed';
    case 'revoked':
      return 'revoked';
    case 'expired':
      return 'expired';
    case 'pending':
      return new Date(invitation.expiresAt).getTime() > now.getTime() ? 'active' : 'expired';
  }
}

/** Solo una invitación activa se comparte o se revoca. */
export const isActiveInvitation = (state: InvitationState): boolean => state === 'active';

/**
 * El código partido en dos mitades con un guion (`7K3M9Q2X` → `7K3M-9Q2X`): se lee y se dicta mejor, y no se parte en dos
 * líneas. El guion es inocuo: el servidor y la pantalla del cliente lo ignoran al canjear (`normalizeInvitationCode`).
 */
export function formatInvitationCode(code: string): string {
  const half = Math.ceil(code.length / 2);
  return code.length < 2 ? code : `${code.slice(0, half)}-${code.slice(half)}`;
}

/**
 * El enlace de invitación: `https://<dominio>/invite/<código>`. Con la app instalada, Android lo abre en ella (App Link
 * verificado, T3.2); sin ella, lo abre la web del dominio. Lleva el código SIN guion, tal y como lo lee la ruta
 * `/invite/[code]` de la app. Es una credencial de un solo uso: no se escribe en registros.
 */
export function buildInvitationLink(host: string, code: string): string {
  return `https://${host}/invite/${encodeURIComponent(code)}`;
}

/** El código con los caracteres separados por espacios, para que el lector de pantalla los deletree en vez de leer una palabra. */
export function spellInvitationCode(code: string): string {
  return [...code].join(' ');
}

/** Las invitaciones activas (las que vencen antes, primero) y el resto (las más recientes, primero). */
export function splitInvitations(
  invitations: readonly Invitation[],
  now: Date,
): { readonly active: readonly Invitation[]; readonly previous: readonly Invitation[] } {
  const active: Invitation[] = [];
  const previous: Invitation[] = [];
  for (const invitation of invitations) {
    (isActiveInvitation(invitationState(invitation, now)) ? active : previous).push(invitation);
  }
  const byExpiry = (a: Invitation, b: Invitation) =>
    new Date(a.expiresAt).getTime() - new Date(b.expiresAt).getTime();
  const byCreation = (a: Invitation, b: Invitation) =>
    new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
  return { active: active.sort(byExpiry), previous: previous.sort(byCreation) };
}
