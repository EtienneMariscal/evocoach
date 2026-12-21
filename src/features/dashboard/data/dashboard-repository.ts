import { z } from 'zod';

import { AppError } from '@/core/errors';
import { getSupabase } from '@/core/supabase';
import { execute } from '@/core/supabase/execute';

import { isDashboardFlag, type DashboardRow } from '../domain/dashboard';
import {
  INACTIVITY_THRESHOLD_MAX_DAYS,
  INACTIVITY_THRESHOLD_MIN_DAYS,
} from '../domain/inactivity-threshold';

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

// El umbral: lo que guarda `professional_profiles` (`smallint` con un CHECK de 1 a 30). Un valor fuera de ese rango no puede venir de la base.
const thresholdRow = z.object({
  inactivity_threshold_days: z
    .number()
    .int()
    .min(INACTIVITY_THRESHOLD_MIN_DAYS)
    .max(INACTIVITY_THRESHOLD_MAX_DAYS),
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
 *   - `readThreshold` y `saveThreshold` (T8.4, ADR 0072): el umbral de inactividad del profesional, una columna de su propia fila de
 *     `professional_profiles`, bajo RLS (la escritura es solo de la fila propia y de esa columna, migración 002: sin migración
 *     nueva; la lectura también la tiene el cliente vinculado, ADR 0072). Es el que usa `get_dashboard` cuando se llama sin argumento. Sin esa fila (no es profesional, o su alta no acabó) la
 *     lectura y el guardado dan `not_found`: la RLS no distingue «no existe» de «no es tuya» y aquí tampoco.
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

  /** Los días del umbral de inactividad guardado de este profesional. */
  async readThreshold(userId: string): Promise<number> {
    const data = await execute(() =>
      getSupabase()
        .from('professional_profiles')
        .select('inactivity_threshold_days')
        .eq('user_id', userId)
        .maybeSingle(),
    );
    return toThreshold(data);
  },

  /** Guarda el umbral y devuelve lo que quedó guardado (la base es la que dice si valió). */
  async saveThreshold(userId: string, days: number): Promise<number> {
    const data = await execute(() =>
      getSupabase()
        .from('professional_profiles')
        .update({ inactivity_threshold_days: days })
        .eq('user_id', userId)
        .select('inactivity_threshold_days')
        .maybeSingle(),
    );
    return toThreshold(data);
  },
};

function toThreshold(data: unknown): number {
  if (data === null) {
    throw new AppError('not_found');
  }
  const reply = thresholdRow.safeParse(data);
  if (!reply.success) {
    throw new AppError('unknown');
  }
  return reply.data.inactivity_threshold_days;
}
