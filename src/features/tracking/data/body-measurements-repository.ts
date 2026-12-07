import { z } from 'zod';

import { AppError } from '@/core/errors';
import { getSupabase } from '@/core/supabase';
import { execute } from '@/core/supabase/execute';

import type { WeightEntry } from '../domain/weight';

/** Cuántos registros de peso se leen como mucho (los más recientes): más de un año de pesos diarios. */
export const WEIGHT_HISTORY_LIMIT = 400;

const weightRow = z.object({
  id: z.string(),
  local_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  value: z.number(),
});

const idRow = z.object({ id: z.string() });

/** Lo que hace falta para guardar el peso de un día. El `id` y la hora los pone el dispositivo (ver `saveWeight`). */
export type SaveWeightInput = {
  /** UUIDv7 NUEVO para si ese día aún no tiene peso; si ya lo tiene, se usa el de su fila. */
  readonly id: string;
  readonly clientId: string;
  /** El día del dispositivo (`YYYY-MM-DD`). */
  readonly localDate: string;
  readonly valueKg: number;
  /** ISO 8601: cuándo lo guardó el cliente (el servidor la acota a «ahora»). */
  readonly clientUpdatedAt: string;
};

/**
 * Peso y medidas del cliente (`body_measurements`, T5.6, ADR 0050). Consultas directas bajo RLS, sin RPC ni migración (la 008 ya
 * da los permisos, el rango por tipo y los triggers). Todo lanza `AppError` (nunca el mensaje del servidor).
 *   - `weightHistory(userId)`: los pesos del cliente, del día más reciente al más antiguo (hasta `WEIGHT_HISTORY_LIMIT`). Pide el
 *     cliente de forma explícita: la RLS también deja leer al profesional vinculado, y esta consulta no debe depender de quién la
 *     haga.
 *   - `saveWeight(input)`: guarda el peso de un día (UN valor por día: la clave natural `(client_id, local_date, type)`). Primero
 *     busca la fila de ese día y luego hace un upsert por `id`, NO por la clave natural: con la natural, una fila que ya existe con
 *     otro id intentaría cambiar su `id` y el trigger lo rechaza («key is immutable»). Con el id de la fila que ya había, corregir
 *     el peso de un día es un `UPDATE`, y repetir la misma escritura (un reintento tras perder la respuesta) es inocuo. Si otro
 *     dispositivo crea ese día entre la búsqueda y la escritura, da `conflict` (clave natural). La búsqueda se hace en la
 *     escritura y no con lo que hay en la caché: el historial está acotado y un día antiguo podría no estar en él.
 */
export const bodyMeasurementsRepository = {
  async weightHistory(userId: string): Promise<readonly WeightEntry[]> {
    const data = await execute(() =>
      getSupabase()
        .from('body_measurements')
        .select('id, local_date, value')
        .eq('client_id', userId)
        .eq('type', 'weight')
        .order('local_date', { ascending: false })
        .limit(WEIGHT_HISTORY_LIMIT),
    );
    const rows = z.array(weightRow).safeParse(data);
    if (!rows.success) {
      throw new AppError('unknown');
    }
    return rows.data.map((row) => ({ id: row.id, localDate: row.local_date, valueKg: row.value }));
  },

  async saveWeight(input: SaveWeightInput): Promise<void> {
    const found = await execute(() =>
      getSupabase()
        .from('body_measurements')
        .select('id')
        .eq('client_id', input.clientId)
        .eq('type', 'weight')
        .eq('local_date', input.localDate)
        .maybeSingle(),
    );
    let id = input.id;
    if (found !== null) {
      const row = idRow.safeParse(found);
      if (!row.success) {
        throw new AppError('unknown');
      }
      id = row.data.id;
    }
    await execute(() =>
      getSupabase().from('body_measurements').upsert(
        {
          id,
          client_id: input.clientId,
          local_date: input.localDate,
          type: 'weight',
          value: input.valueKg,
          client_updated_at: input.clientUpdatedAt,
        },
        { onConflict: 'id' },
      ),
    );
  },
};
