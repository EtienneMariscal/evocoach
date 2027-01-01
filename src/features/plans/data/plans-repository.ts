import { z } from 'zod';

import { AppError } from '@/core/errors';
import { getSupabase } from '@/core/supabase';
import { execute } from '@/core/supabase/execute';

import {
  ACTIVE_PLAN_LIMIT,
  PLAN_KINDS,
  PLAN_LIST_LIMIT,
  type ActivePlan,
  type PlanSummary,
} from '../domain/plan';
import type { PlanInput } from '../domain/plan-form';
import { PLAN_COLUMNS, planRow, toPlanSummary } from './plan-row';

const activePlanRow = z.object({ client_id: z.string(), kind: z.enum(PLAN_KINDS) });

/**
 * Los planes del profesional con sesión (T4.7, ADR 0034). Consultas bajo RLS (el profesional solo ve sus plantillas y los
 * planes de sus clientes con vínculo activo). Todo lanza `AppError` (nunca el mensaje del servidor).
 *   - `list(clientId)`: los planes de ese cliente (de cualquier estado), o las plantillas con `null`. Quien lo muestra los ordena.
 *   - `active()`: qué clientes tienen dieta o rutina vigente (ADR 0106), sin nada más del plan.
 *   - `create(ownerId, clientId, input)`: un plan VACÍO. Siempre nace en borrador: el estado, la versión y la publicación no se
 *     escriben desde la API (los fijan las RPC de la migración 006). Con `clientId` nulo es una plantilla.
 *   - `saveAsTemplate(planId, name)`: una plantilla nueva con una copia de un plan propio (T4.15, ADR 0042).
 *   - `assignTemplate(templateId, clientId, startsOn)`: una plantilla copiada como borrador de un cliente (T4.16, ADR 0043).
 *   - `publish(planId)` y `archive(planId)`: publicar o archivar el plan de un cliente (T4.17, ADR 0044).
 */
export const plansRepository = {
  async list(clientId: string | null): Promise<readonly PlanSummary[]> {
    const data = await execute(() => {
      const query = getSupabase().from('plans').select(PLAN_COLUMNS);
      return (clientId === null ? query.is('client_id', null) : query.eq('client_id', clientId))
        .order('updated_at', { ascending: false })
        .limit(PLAN_LIST_LIMIT);
    });
    const rows = z.array(planRow).safeParse(data);
    if (!rows.success) {
      throw new AppError('unknown');
    }
    return rows.data.map(toPlanSummary);
  },

  async active(): Promise<readonly ActivePlan[]> {
    const rows = z
      .array(activePlanRow)
      .safeParse(
        await execute(() =>
          getSupabase()
            .from('plans')
            .select('client_id, kind')
            .eq('status', 'active')
            .not('client_id', 'is', null)
            .limit(ACTIVE_PLAN_LIMIT),
        ),
      );
    if (!rows.success) {
      throw new AppError('unknown');
    }
    return rows.data.map((row) => ({ clientId: row.client_id, kind: row.kind }));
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
        .select(PLAN_COLUMNS)
        .single(),
    );
    const row = planRow.safeParse(data);
    if (!row.success) {
      throw new AppError('unknown');
    }
    return toPlanSummary(row.data);
  },

  /** Copia un plan propio como plantilla nueva en borrador (RPC `save_as_template`, T4.15) y devuelve el id de la plantilla. */
  async saveAsTemplate(planId: string, name: string): Promise<string> {
    return parseId(
      await execute(() =>
        getSupabase().rpc('save_as_template', { p_plan_id: planId, p_name: name }),
      ),
    );
  },

  /**
   * Copia una plantilla propia como borrador de un cliente con vínculo activo (RPC `assign_template`, T4.16, ADR 0043) y devuelve
   * el id del plan nuevo. `startsOn` es el día `YYYY-MM-DD` o `null` (sin fecha). La plantilla no cambia.
   */
  async assignTemplate(
    templateId: string,
    clientId: string,
    startsOn: string | null,
  ): Promise<string> {
    return parseId(
      await execute(() =>
        getSupabase().rpc('assign_template', {
          p_template_id: templateId,
          p_client_id: clientId,
          // La RPC lo declara con `default null`: sin fecha no se manda el parámetro.
          ...(startsOn === null ? {} : { p_starts_on: startsOn }),
        }),
      ),
    );
  },

  /**
   * Publica el plan de un cliente (RPC `publish_plan`, T4.17, ADR 0044): un borrador pasa a activo y archiva el activo anterior de ese
   * cliente y tipo; un plan ya activo sube de versión. En los dos casos el cliente recibe un aviso en cola. Devuelve el plan como queda.
   */
  async publish(planId: string): Promise<PlanSummary> {
    return parsePlan(await execute(() => getSupabase().rpc('publish_plan', { p_plan_id: planId })));
  },

  /** Archiva el plan activo de un cliente (RPC `archive_plan`, T4.17, ADR 0044): pasa al histórico y ya no se edita. */
  async archive(planId: string): Promise<PlanSummary> {
    return parsePlan(await execute(() => getSupabase().rpc('archive_plan', { p_plan_id: planId })));
  },
};

/** El plan que devuelven las RPC de publicar y archivar (la fila entera de `plans`): otra forma es un error. */
function parsePlan(data: unknown): PlanSummary {
  const row = planRow.safeParse(data);
  if (!row.success) {
    throw new AppError('unknown');
  }
  return toPlanSummary(row.data);
}

/** El id (uuid como texto) que devuelven las RPC que crean un plan: otra forma es un error, no un plan a medias. */
function parseId(data: unknown): string {
  const id = z.string().min(1).safeParse(data);
  if (!id.success) {
    throw new AppError('unknown');
  }
  return id.data;
}
