import { z } from 'zod';

import { AppError, mapResultError, mapSupabaseError } from '@/core/errors';
import { getSupabase } from '@/core/supabase';

import type { MyProfessional } from '../domain/link';

const myProfessionalReply = z.object({
  link_id: z.string(),
  started_at: z.string(),
  professional: z.object({
    full_name: z.string(),
    business_name: z.string().nullable(),
  }),
});

const redeemReply = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true) }),
  z.object({ ok: z.literal(false), error: z.unknown() }),
]);

// `end_link` devuelve la fila del vínculo ya terminado (y la devuelve igual si ya lo estaba: es idempotente).
const endLinkReply = z.object({ status: z.literal('ended') });

/**
 * Ejecuta una petición y devuelve sus datos, o lanza un `AppError` (nunca el mensaje del servidor). Un fallo del cliente sin
 * respuesta (sin red) se reduce igual.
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

/**
 * El vínculo del cliente con sesión. Todo lanza `AppError`:
 *   - `myProfessional`: el profesional con vínculo activo, o `null` si no tiene (RPC `my_professional`, migración 014: el
 *     cliente no lee `profiles`, su nombre llega por RPC).
 *   - `redeem`: canjea un código y crea el vínculo (RPC `redeem_invitation`, migración 007). Los fallos que dependen del
 *     código llegan en el resultado (`invitation_invalid`, `invitation_expired`, `already_linked`, `forbidden`) y aquí se
 *     lanzan igual; `rate_limited` (10 intentos por hora, compartidos con la comprobación del código) ya llega como error.
 *   - `endLink`: termina un vínculo (RPC `end_link`, migración 007) desde cualquiera de las dos partes: el profesional pierde el
 *     acceso al instante y los planes activos del par se archivan. `forbidden` si el vínculo no es suyo (o no existe).
 */
export const linksRepository = {
  async myProfessional(): Promise<MyProfessional | null> {
    const data = await execute(() => getSupabase().rpc('my_professional'));
    if (data === null) {
      return null;
    }
    const reply = myProfessionalReply.safeParse(data);
    if (!reply.success) {
      throw new AppError('unknown');
    }
    return {
      linkId: reply.data.link_id,
      startedAt: reply.data.started_at,
      fullName: reply.data.professional.full_name,
      businessName: reply.data.professional.business_name,
    };
  },

  async redeem(code: string): Promise<void> {
    const reply = redeemReply.safeParse(
      await execute(() => getSupabase().rpc('redeem_invitation', { p_code: code })),
    );
    if (!reply.success) {
      throw new AppError('unknown');
    }
    if (!reply.data.ok) {
      throw new AppError(mapResultError(reply.data.error).code);
    }
  },

  async endLink(linkId: string): Promise<void> {
    const reply = endLinkReply.safeParse(
      await execute(() => getSupabase().rpc('end_link', { p_link_id: linkId })),
    );
    // Cualquier otra cosa (un vínculo que sigue abierto, una forma inesperada) no es «terminado»: no se da por hecho.
    if (!reply.success) {
      throw new AppError('unknown');
    }
  },
};
