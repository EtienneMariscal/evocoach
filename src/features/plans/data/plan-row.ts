import { z } from 'zod';

import { PLAN_KINDS, PLAN_STATUSES, type PlanSummary } from '../domain/plan';

/** Las columnas de un plan que lee la app, y su forma validada: las comparten la lista y el constructor. */
export const PLAN_COLUMNS = 'id, kind, name, status, client_id, updated_at';

export const planRow = z.object({
  id: z.string(),
  kind: z.enum(PLAN_KINDS),
  name: z.string(),
  status: z.enum(PLAN_STATUSES),
  client_id: z.string().nullable(),
  updated_at: z.string(),
});

export const toPlanSummary = (row: z.infer<typeof planRow>): PlanSummary => ({
  id: row.id,
  kind: row.kind,
  name: row.name,
  status: row.status,
  clientId: row.client_id,
  updatedAt: row.updated_at,
});
