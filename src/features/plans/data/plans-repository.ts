import { z } from 'zod';

import { AppError } from '@/core/errors';
import { getSupabase } from '@/core/supabase';
import { execute } from '@/core/supabase/execute';

import { PLAN_KINDS, PLAN_LIST_LIMIT, PLAN_STATUSES, type PlanSummary } from '../domain/plan';
import type { PlanInput } from '../domain/plan-form';

const COLUMNS = 'id, kind, name, status, client_id, updated_at';

const planRow = z.object({
  id: z.string(),
  kind: z.enum(PLAN_KINDS),
  name: z.string(),
  status: z.enum(PLAN_STATUSES),
  client_id: z.string().nullable(),
  updated_at: z.string(),
});

const toSummary = (row: z.infer<typeof planRow>): PlanSummary => ({
  id: row.id,
  kind: row.kind,
  name: row.name,
  status: row.status,
  clientId: row.client_id,
  updatedAt: row.updated_at,
});

/**
 * Los planes del profesional con sesión (T4.7, ADR 0034). Consultas bajo RLS (el profesional solo ve sus plantillas y los
 * planes de sus clientes con vínculo activo). Todo lanza `AppError` (nunca el mensaje del servidor).
 *   - `list(clientId)`: los planes de ese cliente (de cualquier estado), o las plantillas con `null`. Quien lo muestra los ordena.
 *   - `create(ownerId, clientId, input)`: un plan VACÍO. Siempre nace en borrador: el estado, la versión y la publicación no se
 *     escriben desde la API (los fijan las RPC de la migración 006). Con `clientId` nulo es una plantilla.
 */
export const plansRepository = {
  async list(clientId: string | null): Promise<readonly PlanSummary[]> {
    const data = await execute(() => {
      const query = getSupabase().from('plans').select(COLUMNS);
      return (clientId === null ? query.is('client_id', null) : query.eq('client_id', clientId))
        .order('updated_at', { ascending: false })
        .limit(PLAN_LIST_LIMIT);
    });
    const rows = z.array(planRow).safeParse(data);
    if (!rows.success) {
      throw new AppError('unknown');
    }
    return rows.data.map(toSummary);
  },

  async create(ownerId: string, clientId: string | null, input: PlanInput): Promise<PlanSummary> {
    const data = await execute(() =>
      getSupabase()
        .from('plans')
        .insert({
          professional_id: ownerId,
          client_id: clientId,
          kind: input.kind,
          name: input.name,
        })
        .select(COLUMNS)
        .single(),
    );
    const row = planRow.safeParse(data);
    if (!row.success) {
      throw new AppError('unknown');
    }
    return toSummary(row.data);
  },
};
