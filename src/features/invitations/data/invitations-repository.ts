import { z } from 'zod';

import { AppError, mapSupabaseError } from '@/core/errors';
import { getSupabase } from '@/core/supabase';

import { INVITATION_RECORD_STATUSES, type Invitation } from '../domain/invitation';

/** Las que se piden: de sobra para las activas (hay un máximo de 50) y el historial reciente. */
export const INVITATION_LIST_LIMIT = 100;

const COLUMNS = 'id, code, status, created_at, expires_at, redeemed_at';

const invitationRow = z.object({
  id: z.string(),
  code: z.string(),
  status: z.enum(INVITATION_RECORD_STATUSES),
  created_at: z.string(),
  expires_at: z.string(),
  redeemed_at: z.string().nullable(),
});

type InvitationRow = z.infer<typeof invitationRow>;

const toInvitation = (row: InvitationRow): Invitation => ({
  id: row.id,
  code: row.code,
  status: row.status,
  createdAt: row.created_at,
  expiresAt: row.expires_at,
  redeemedAt: row.redeemed_at,
});

/**
 * Ejecuta una petición y devuelve sus datos, o lanza un `AppError` (nunca el mensaje del servidor: el de una restricción puede
 * llevar la fila entera). Un fallo del cliente sin respuesta (sin red) se reduce igual.
 */
async function execute(
  request: () => PromiseLike<{ data: unknown; error: unknown }>,
): Promise<unknown> {
  let reply: { data: unknown; error: unknown };
  try {
    reply = await request();
  } catch (error) {
    throw mapSupabaseError(error);
  }
  if (reply.error !== null) {
    throw mapSupabaseError(reply.error);
  }
  return reply.data;
}

function parseOne(data: unknown): Invitation {
  const row = invitationRow.safeParse(data);
  if (!row.success) {
    throw new AppError('unknown');
  }
  return toInvitation(row.data);
}

/**
 * Las invitaciones del profesional con sesión. Leer es una consulta bajo RLS (el profesional solo ve las suyas); crear y
 * revocar son RPC (migración 007: la API no escribe en `invitations`). Todo lanza `AppError`:
 *   - `create`: `forbidden`, `too_many_invitations` (50 activas), `rate_limited` (20 por hora).
 *   - `revoke`: `forbidden` (no existe o no es suya), `invalid_invitation_state` (ya canjeada). Repetirlo no hace nada.
 */
export const invitationsRepository = {
  /** Las más recientes primero. */
  async list(): Promise<readonly Invitation[]> {
    const data = await execute(() =>
      getSupabase()
        .from('invitations')
        .select(COLUMNS)
        .order('created_at', { ascending: false })
        .limit(INVITATION_LIST_LIMIT),
    );
    const rows = z.array(invitationRow).safeParse(data);
    if (!rows.success) {
      throw new AppError('unknown');
    }
    return rows.data.map(toInvitation);
  },

  /** Crea una invitación nueva (código al azar, caduca a los 7 días). */
  async create(): Promise<Invitation> {
    return parseOne(await execute(() => getSupabase().rpc('create_invitation')));
  },

  /** Revoca una invitación pendiente: su código deja de valer. */
  async revoke(id: string): Promise<Invitation> {
    return parseOne(await execute(() => getSupabase().rpc('revoke_invitation', { p_id: id })));
  },
};
