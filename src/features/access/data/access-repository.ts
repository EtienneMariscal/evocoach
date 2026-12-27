import { z } from 'zod';

import { AppError } from '@/core/errors';
import { getSupabase } from '@/core/supabase';
import { execute } from '@/core/supabase/execute';

import { accessKind, type AccessRecord, type ClientAccess } from '../domain/access';

const rowsSchema = z.array(
  z
    .object({
      id: z.number(),
      at: z.string(),
      action: z.string(),
      actor_name: z.string().nullable(),
    })
    .transform(({ id, at, action, actor_name }): AccessRecord => ({
      id,
      at,
      kind: accessKind(action),
      actorName: actor_name,
    })),
);

/**
 * El registro de accesos (T9.7, ADR 0092, migración 041). Todo lanza `AppError`:
 *   - `list`: quién ha abierto los datos de la persona con sesión, lo último primero;
 *   - `log`: el profesional ha abierto algo de un cliente suyo. Repetirlo en la misma hora no añade nada.
 */
export const accessRepository = {
  async list(): Promise<readonly AccessRecord[]> {
    const rows = rowsSchema.safeParse(await execute(() => getSupabase().rpc('my_access_logs')));
    if (!rows.success) {
      throw new AppError('unknown');
    }
    return rows.data;
  },

  async log({ action, clientId, checkinId }: ClientAccess): Promise<void> {
    await execute(() =>
      getSupabase().rpc('log_client_access', {
        p_client_id: clientId,
        p_action: action,
        ...(checkinId === undefined ? {} : { p_resource_id: checkinId }),
      }),
    );
  },
};
