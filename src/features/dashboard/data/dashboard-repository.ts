import { z } from 'zod';

import { AppError } from '@/core/errors';
import { getSupabase } from '@/core/supabase';
import { execute } from '@/core/supabase/execute';

import { isDashboardFlag, type DashboardRow } from '../domain/dashboard';

const count = z.number().int().min(0);

// Los tipos generados de la RPC dicen «no nulo» para todo (PostgREST no sabe qué columnas de una función pueden ser nulas): los
// nulables se declaran aquí, y es este esquema, no el tipo generado, el que manda (ADR 0070).
const row = z.object({
  client_id: z.string(),
  full_name: z.string().nullable(),
  link_started_at: z.string(),
  last_activity_at: z.string().nullable(),
  days_inactive: count,
  adherence_7d: count.max(100).nullable(),
  adherence_computed_at: z.string().nullable(),
  last_checkin_at: z.string().nullable(),
  checkins_to_review: count,
  checkins_overdue: count,
  flags: z.array(z.string()),
});

const toRow = (reply: z.infer<typeof row>): DashboardRow => ({
  clientId: reply.client_id,
  fullName: reply.full_name,
  linkStartedAt: reply.link_started_at,
  lastActivityAt: reply.last_activity_at,
  daysInactive: reply.days_inactive,
  adherence7d: reply.adherence_7d,
  adherenceComputedAt: reply.adherence_computed_at,
  lastCheckinAt: reply.last_checkin_at,
  checkinsToReview: reply.checkins_to_review,
  checkinsOverdue: reply.checkins_overdue,
  // Una bandera que la app no conoce (un servidor más nuevo) se ignora en vez de romper el panel entero.
  flags: reply.flags.filter(isDashboardFlag),
});

/**
 * El panel del profesional con sesión (T8.3, ADR 0071). Lanza `AppError` (nunca el mensaje del servidor).
 *   - `read`: la RPC `get_dashboard` (migración 029) sin argumentos, así que usa el umbral de inactividad guardado del profesional:
 *     una fila por cliente con vínculo activo, YA ordenada por riesgo y con tope de `DASHBOARD_LIMIT`. Quien no es profesional
 *     recibe `forbidden`. Aquí no se reordena ni se recorta nada.
 */
export const dashboardRepository = {
  async read(): Promise<readonly DashboardRow[]> {
    const data = await execute(() => getSupabase().rpc('get_dashboard'));
    const rows = z.array(row).safeParse(data);
    if (!rows.success) {
      throw new AppError('unknown');
    }
    return rows.data.map(toRow);
  },
};
