import { z } from 'zod';

import { AppError } from '@/core/errors';
import { getSupabase } from '@/core/supabase';
import { execute } from '@/core/supabase/execute';

import type { Announcement } from '../domain/announcement';

const rows = z.array(
  z.object({
    id: z.string(),
    title: z.string(),
    body: z.string(),
    // Una página que esta versión de la app no conoce se queda sin enlace: el aviso tiene que salir igual.
    link: z.enum(['terms', 'privacy', 'support']).nullable().catch(null),
  }),
);

/** Los avisos para todas las cuentas (migración 051, ADR 0115): los que faltan por leer y marcar uno como leído. Lanza `AppError`. */
export const announcementsRepository = {
  async unread(): Promise<readonly Announcement[]> {
    const reply = rows.safeParse(await execute(() => getSupabase().rpc('my_announcements')));
    if (!reply.success) {
      throw new AppError('unknown');
    }
    return reply.data;
  },

  async markRead(id: string): Promise<void> {
    await execute(() => getSupabase().rpc('read_announcement', { p_id: id }));
  },
};
