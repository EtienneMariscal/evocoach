import { z } from 'zod';

import { AppError } from '@/core/errors';
import { getSupabase } from '@/core/supabase';
import { execute } from '@/core/supabase/execute';

/**
 * El borrado de la propia cuenta (T9.4, ADR 0084). Todo lanza `AppError`:
 *   - `request`: lo pide y devuelve cuándo se borrará (pedirlo otra vez devuelve la misma fecha);
 *   - `cancel`: lo cancela. Sin nada pendiente no es un error; con el borrado ya empezado es `deletion_started`.
 */
export const accountDeletionRepository = {
  async request(): Promise<string> {
    const reply = z
      .string()
      .min(1)
      .safeParse(await execute(() => getSupabase().rpc('request_account_deletion')));
    if (!reply.success) {
      throw new AppError('unknown');
    }
    return reply.data;
  },

  async cancel(): Promise<void> {
    await execute(() => getSupabase().rpc('cancel_account_deletion'));
  },
};
