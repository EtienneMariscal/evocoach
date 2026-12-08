import { z } from 'zod';

import { AppError } from '@/core/errors';
import { getSupabase } from '@/core/supabase';
import { execute } from '@/core/supabase/execute';

import type { MeasurementEntry, MeasurementType } from '../domain/measurements';
import type { WeightEntry } from '../domain/weight';

/** Cuántos registros de peso se leen como mucho (los más recientes): más de un año de pesos diarios. */
export const WEIGHT_HISTORY_LIMIT = 400;

/** Cuántos registros se leen como mucho de UN tipo de medida (los más recientes): más de un año de medidas diarias. */
export const MEASUREMENT_HISTORY_LIMIT = 400;

const historyRow = z.object({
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

/** Lo que hace falta para guardar una medida de un día: como el peso, con el tipo y el valor en la unidad de ese tipo. */
export type SaveMeasurementInput = {
  /** UUIDv7 NUEVO para si ese tipo aún no tiene medida ese día; si ya la tiene, se usa el de su fila. */
  readonly id: string;
  readonly clientId: string;
  readonly type: MeasurementType;
  /** El día del dispositivo (`YYYY-MM-DD`). */
  readonly localDate: string;
  readonly value: number;
  /** ISO 8601: cuándo lo guardó el cliente (el servidor la acota a «ahora»). */
  readonly clientUpdatedAt: string;
};

type HistoryRow = { readonly id: string; readonly localDate: string; readonly value: number };

/** Los registros de UN tipo del cliente, del día más reciente al más antiguo y con tope. Pide el cliente de forma explícita. */
async function readHistory(
  userId: string,
  type: 'weight' | MeasurementType,
  limit: number,
): Promise<readonly HistoryRow[]> {
  const data = await execute(() =>
    getSupabase()
      .from('body_measurements')
      .select('id, local_date, value')
      .eq('client_id', userId)
      .eq('type', type)
      .order('local_date', { ascending: false })
      .limit(limit),
  );
  const rows = z.array(historyRow).safeParse(data);
  if (!rows.success) {
    throw new AppError('unknown');
  }
  return rows.data.map((row) => ({ id: row.id, localDate: row.local_date, value: row.value }));
}

type DayWrite = {
  readonly id: string;
  readonly clientId: string;
  readonly localDate: string;
  readonly value: number;
  readonly clientUpdatedAt: string;
};

/**
 * Guarda el valor de UN tipo en un día (UN valor por tipo y día: la clave natural `(client_id, local_date, type)`). Primero busca
 * la fila de ese tipo y día y luego hace un upsert por `id`, NO por la clave natural: con la natural, una fila que ya existe con
 * otro id intentaría cambiar su `id` y el trigger lo rechaza («key is immutable»). Con el id de la fila que ya había, corregir un
 * día es un `UPDATE`, y repetir la misma escritura (un reintento tras perder la respuesta) es inocuo. Si otro dispositivo crea
 * esa fila entre la búsqueda y la escritura, da `conflict` (clave natural). La búsqueda se hace en la escritura y no con lo que
 * hay en la caché: el historial está acotado y un día antiguo podría no estar en él.
 */
async function saveForDay(type: 'weight' | MeasurementType, input: DayWrite): Promise<void> {
  const found = await execute(() =>
    getSupabase()
      .from('body_measurements')
      .select('id')
      .eq('client_id', input.clientId)
      .eq('type', type)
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
        type,
        value: input.value,
        client_updated_at: input.clientUpdatedAt,
      },
      { onConflict: 'id' },
    ),
  );
}

/**
 * Peso y medidas del cliente (`body_measurements`, T5.6 y T5.7, ADR 0050 y 0053). Consultas directas bajo RLS, sin RPC ni
 * migración (la 008 ya da los permisos, el rango por tipo y los triggers). Todo lanza `AppError` (nunca el mensaje del servidor).
 *   - `weightHistory(userId)`, `measurementHistory(userId, type)`: los registros de UN tipo del cliente, del día más reciente al
 *     más antiguo (hasta `WEIGHT_HISTORY_LIMIT` / `MEASUREMENT_HISTORY_LIMIT`). Piden el cliente de forma explícita: la RLS también
 *     deja leer al profesional vinculado, y estas consultas no deben depender de quién las haga.
 *   - `saveWeight(input)`, `saveMeasurement(input)`: guardan el valor de un día (ver `saveForDay`).
 */
export const bodyMeasurementsRepository = {
  async weightHistory(userId: string): Promise<readonly WeightEntry[]> {
    const rows = await readHistory(userId, 'weight', WEIGHT_HISTORY_LIMIT);
    return rows.map((row) => ({ id: row.id, localDate: row.localDate, valueKg: row.value }));
  },

  async saveWeight(input: SaveWeightInput): Promise<void> {
    await saveForDay('weight', {
      id: input.id,
      clientId: input.clientId,
      localDate: input.localDate,
      value: input.valueKg,
      clientUpdatedAt: input.clientUpdatedAt,
    });
  },

  async measurementHistory(
    userId: string,
    type: MeasurementType,
  ): Promise<readonly MeasurementEntry[]> {
    const rows = await readHistory(userId, type, MEASUREMENT_HISTORY_LIMIT);
    return rows.map((row) => ({
      id: row.id,
      type,
      localDate: row.localDate,
      value: row.value,
    }));
  },

  async saveMeasurement(input: SaveMeasurementInput): Promise<void> {
    await saveForDay(input.type, {
      id: input.id,
      clientId: input.clientId,
      localDate: input.localDate,
      value: input.value,
      clientUpdatedAt: input.clientUpdatedAt,
    });
  },
};
