import { z } from 'zod';

import { AppError, mapSupabaseError } from '@/core/errors';
import { getSupabase } from '@/core/supabase';

import type { ClientSummary } from '../domain/client-list';

/** Los que se piden: de sobra para un profesional en la beta (la lista con paginación llega con el panel, T8.2). */
export const CLIENT_LIST_LIMIT = 500;

// El perfil se trae con la clave foránea compuesta del vínculo (`client_links_client_fkey`): la política de lectura de
// `profiles` deja ver solo a los clientes con vínculo activo, que es lo que se filtra también aquí. Con `!inner` no sale el vínculo cuyo perfil
// no se puede leer: el de quien ha pedido borrar su cuenta (T9.4), que saldría sin nombre.
const COLUMNS = 'id, client_id, started_at, profiles!client_links_client_fkey!inner(full_name)';

const clientRow = z.object({
  id: z.string(),
  client_id: z.string(),
  started_at: z.string(),
  profiles: z.object({ full_name: z.string().nullable() }).nullable(),
});

const toSummary = (row: z.infer<typeof clientRow>): ClientSummary => ({
  linkId: row.id,
  clientId: row.client_id,
  fullName: row.profiles?.full_name ?? null,
  startedAt: row.started_at,
});

/**
 * Los clientes del profesional con sesión. Es una consulta bajo RLS (el profesional solo ve sus vínculos y los perfiles de sus
 * clientes activos). Lanza `AppError` (nunca el mensaje del servidor: el de una restricción puede llevar la fila entera).
 */
export const clientsRepository = {
  /** Los clientes con vínculo activo, en el orden que devuelva la base: quien lo muestra los ordena. */
  async list(): Promise<readonly ClientSummary[]> {
    let reply: { data: unknown; error: unknown };
    try {
      reply = await getSupabase()
        .from('client_links')
        .select(COLUMNS)
        .eq('status', 'active')
        .order('started_at', { ascending: false })
        .limit(CLIENT_LIST_LIMIT);
    } catch (error) {
      throw mapSupabaseError(error);
    }
    if (reply.error !== null) {
      throw mapSupabaseError(reply.error);
    }
    const rows = z.array(clientRow).safeParse(reply.data);
    if (!rows.success) {
      throw new AppError('unknown');
    }
    return rows.data.map(toSummary);
  },

  /**
   * Un cliente con vínculo activo por el id de la CUENTA del cliente (no el del vínculo), o `null` si no hay ninguno: no existe,
   * el vínculo terminó o es de otro profesional (la RLS no distingue esos casos y aquí tampoco).
   */
  async get(clientId: string): Promise<ClientSummary | null> {
    let reply: { data: unknown; error: unknown };
    try {
      reply = await getSupabase()
        .from('client_links')
        .select(COLUMNS)
        .eq('client_id', clientId)
        .eq('status', 'active')
        .maybeSingle();
    } catch (error) {
      throw mapSupabaseError(error);
    }
    if (reply.error !== null) {
      throw mapSupabaseError(reply.error);
    }
    if (reply.data === null) {
      return null;
    }
    const row = clientRow.safeParse(reply.data);
    if (!row.success) {
      throw new AppError('unknown');
    }
    return toSummary(row.data);
  },
};
