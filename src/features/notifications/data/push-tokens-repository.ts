import { z } from 'zod';

import { AppError } from '@/core/errors';
import type { PushDevice } from '@/core/notifications';
import { getSupabase } from '@/core/supabase';
import { execute } from '@/core/supabase/execute';

const registered = z.string().uuid();

/**
 * Los dispositivos de la cuenta para recibir avisos (T8.5, ADR 0074). Lanza `AppError` (nunca el mensaje del servidor).
 *   - `register`: la RPC `register_push_token` (migración 031): crea el token del dispositivo o lo reactiva si ya era de esta cuenta, o lo
 *     reasigna si era de otra (el mismo móvil con dos cuentas). Devuelve el id de la fila.
 *   - `revoke`: marca el token como revocado (`revoked_at`), con un UPDATE bajo RLS (solo toca las filas propias, migración 012). Es lo que
 *     se hace al cerrar la sesión. Que no haya fila (ya borrada, o de otra cuenta) NO es un error.
 */
export const pushTokensRepository = {
  async register(device: PushDevice): Promise<string> {
    const data = await execute(() =>
      getSupabase().rpc('register_push_token', {
        p_expo_token: device.token,
        p_platform: device.platform,
      }),
    );
    const id = registered.safeParse(data);
    if (!id.success) {
      throw new AppError('unknown');
    }
    return id.data;
  },

  async revoke(token: string): Promise<void> {
    await execute(() =>
      getSupabase()
        .from('push_tokens')
        .update({ revoked_at: new Date().toISOString() })
        .eq('expo_token', token),
    );
  },
};
