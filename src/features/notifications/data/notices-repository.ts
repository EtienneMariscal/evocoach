import { z } from 'zod';

import { AppError } from '@/core/errors';
import { getSupabase } from '@/core/supabase';
import { execute } from '@/core/supabase/execute';

import type { Notice } from '../domain/notification-link';

/** El tipo es un texto y no una lista cerrada: uno de una versión posterior no es un error, solo no lleva a ninguna pantalla. */
const row = z.object({ kind: z.string(), payload: z.record(z.string(), z.unknown()) }).nullable();

/**
 * Los avisos del servidor (T8.11, ADR 0080), en `notifications` bajo RLS (migración 012: solo los propios). `read` da el tipo y los
 * identificadores de uno, o `null` si no existe o es de otra cuenta. Lanza `AppError`, nunca el mensaje del servidor.
 */
export const noticesRepository = {
  async read(userId: string, noticeId: string): Promise<Notice | null> {
    const data = await execute(() =>
      getSupabase()
        .from('notifications')
        .select('kind, payload')
        .eq('id', noticeId)
        .eq('user_id', userId)
        .maybeSingle(),
    );
    const reply = row.safeParse(data);
    if (!reply.success) {
      throw new AppError('unknown');
    }
    return reply.data;
  },
};
