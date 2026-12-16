import { z } from 'zod';

import { AppError } from '@/core/errors';
import { getSupabase } from '@/core/supabase';
import { execute } from '@/core/supabase/execute';

import {
  isCheckinWeekday,
  type AssignmentInput,
  type CheckinAssignment,
} from '../domain/assignment';

// La plantilla se trae con la clave foránea compuesta del vínculo (`client_links_checkin_template_fkey`, migración 009): el nombre sale
// de la plantilla propia, que el profesional lee bajo RLS. Un vínculo sin asignación trae las dos columnas nulas y el recurso nulo.
const COLUMNS =
  'checkin_template_id, checkin_weekday, checkin_templates!client_links_checkin_template_fkey(name)';

const assignmentRow = z.object({
  checkin_template_id: z.string().nullable(),
  checkin_weekday: z.number().nullable(),
  checkin_templates: z.object({ name: z.string() }).nullable(),
});

/**
 * El cuestionario de check-in de cada cliente del profesional con sesión (T7.7, ADR 0064). La lectura es una consulta bajo RLS
 * sobre `client_links`; escribir es por RPC (la API no escribe `client_links`). Todo lanza `AppError` (nunca el mensaje del servidor).
 *   - `read(clientId)`: la asignación del vínculo ACTIVO con ese cliente, o `null` si no tiene (o no hay vínculo activo: la ficha
 *     ya lo dice antes). La plantilla y el día van siempre juntos: si falta uno, no hay asignación.
 *   - `assign(clientId, { templateId, weekday })`: asigna (o cambia) la plantilla y el día, en una sola RPC. `forbidden` (la plantilla
 *     no es suya), `not_linked` (el cliente no es suyo o el vínculo terminó), `conflict` (la plantilla está archivada).
 *   - `clear(clientId)`: la quita; quitar lo que no hay no falla.
 */
export const checkinAssignmentRepository = {
  async read(clientId: string): Promise<CheckinAssignment | null> {
    const data = await execute(() =>
      getSupabase()
        .from('client_links')
        .select(COLUMNS)
        .eq('client_id', clientId)
        .eq('status', 'active')
        .maybeSingle(),
    );
    if (data === null) {
      return null;
    }
    const row = assignmentRow.safeParse(data);
    if (!row.success) {
      throw new AppError('unknown');
    }
    const { checkin_template_id: templateId, checkin_weekday: weekday } = row.data;
    const template = row.data.checkin_templates;
    if (templateId === null || template === null || !isCheckinWeekday(weekday)) {
      return null;
    }
    return { templateId, templateName: template.name, weekday };
  },

  async assign(clientId: string, input: AssignmentInput): Promise<void> {
    await execute(() =>
      getSupabase().rpc('assign_checkin_template', {
        p_client_id: clientId,
        p_template_id: input.templateId,
        p_weekday: input.weekday,
      }),
    );
  },

  async clear(clientId: string): Promise<void> {
    await execute(() => getSupabase().rpc('clear_checkin_assignment', { p_client_id: clientId }));
  },
};
