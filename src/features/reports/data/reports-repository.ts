import { getSupabase } from '@/core/supabase';
import { execute } from '@/core/supabase/execute';

import type { Report } from '../domain/report-form';

/**
 * Denunciar a la otra persona del vínculo (RPC `report_content`, migración 050, ADR 0113). Lanza `AppError`. Repetir la misma no abre otra, así que
 * reintentar tras perder la respuesta no molesta a nadie. No hay forma de leerlas desde la app.
 */
export const reportsRepository = {
  async send({ reason, details, clientId, photoId }: Report): Promise<void> {
    await execute(() =>
      getSupabase().rpc('report_content', {
        p_reason: reason,
        ...(details === null ? {} : { p_details: details }),
        ...(clientId === null ? {} : { p_client_id: clientId }),
        ...(photoId === null ? {} : { p_photo_id: photoId }),
      }),
    );
  },
};
