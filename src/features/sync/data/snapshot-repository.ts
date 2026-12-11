import {
  clientSnapshotRangeSchema,
  clientSnapshotSchema,
  type ClientSnapshot,
} from '@contracts/sync';

import { AppError } from '@/core/errors';
import { getSupabase } from '@/core/supabase';
import { execute } from '@/core/supabase/execute';

/**
 * El snapshot del cliente (T6.8, ADR 0002): lo que el dispositivo guarda por adelantado para abrir sin red, en UNA llamada a
 * `get_client_snapshot` (migración 022; lee bajo la RLS del propio cliente). Todo lanza `AppError` (nunca el mensaje del servidor).
 *   - `get(from, to)`: la dieta y la rutina activas, las marcas de comidas y los entrenos de esos días (más los últimos terminados
 *     de cada día de la rutina), las medidas de los últimos 30 días y el check-in pendiente. Valida la ventana (62 días como mucho)
 *     ANTES de llamar y la respuesta con el contrato compartido (`shared/contracts/sync.ts`): una respuesta con otra forma es
 *     `unknown`, nunca un dato a medias en la caché.
 */
export const snapshotRepository = {
  async get(from: string, to: string): Promise<ClientSnapshot> {
    if (!clientSnapshotRangeSchema.safeParse({ from, to }).success) {
      throw new AppError('validation');
    }
    const data = await execute(() =>
      getSupabase().rpc('get_client_snapshot', { p_from: from, p_to: to }),
    );
    const snapshot = clientSnapshotSchema.safeParse(data);
    if (!snapshot.success) {
      throw new AppError('unknown');
    }
    return snapshot.data;
  },
};
