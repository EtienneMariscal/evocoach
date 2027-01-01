import { z } from 'zod';

import { AppError } from '@/core/errors';
import { enqueueSyncWrite } from '@/core/offline';
import { getSupabase } from '@/core/supabase';
import { execute } from '@/core/supabase/execute';

import {
  MEASUREMENT_TYPES,
  type MeasurementEntry,
  type MeasurementType,
} from '../domain/measurements';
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

/** Cuántas medidas se leen como mucho de TODOS los tipos a la vez, para el resumen de la ficha: con los seis cada semana, más de un año. */
export const RECENT_MEASUREMENTS_LIMIT = 400;

const recentRow = historyRow.extend({ type: z.enum(MEASUREMENT_TYPES) });

/** Lo que hace falta para guardar el peso de un día. El `id` y la hora los pone el dispositivo (ver `saveWeight`). */
export type SaveWeightInput = {
  /** UUIDv7 del registro: es el de la fila si ese día aún no tiene peso (si ya lo tiene, el servidor conserva el primer id). */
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
  /** UUIDv7 del registro: es el de la fila si ese tipo aún no tiene medida ese día (si ya la tiene, el servidor conserva el primer id). */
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

/**
 * Peso y medidas del cliente (`body_measurements`, T5.6 y T5.7, ADR 0050 y 0053; escritura por la outbox desde T6.6b, ADR 0002).
 * Las lecturas son consultas directas bajo RLS; las escrituras GUARDAN la operación en la cola del dispositivo y la mandan a la RPC
 * `upsert_measurement` (migración 022): estado completo, último escritor gana por la clave natural `(cliente, día, tipo)`, así que
 * ya no hace falta buscar antes la fila del día ni queda el `conflict` entre dos dispositivos. El peso es la medida `weight`. Todo
 * lanza `AppError` (nunca el mensaje del servidor).
 *   - `weightHistory(userId)`, `measurementHistory(userId, type)`: los registros de UN tipo del cliente, del día más reciente al
 *     más antiguo (hasta `WEIGHT_HISTORY_LIMIT` / `MEASUREMENT_HISTORY_LIMIT`). Piden el cliente de forma explícita: la RLS también
 *     deja leer al profesional vinculado, y estas consultas no deben depender de quién las haga.
 *   - `recentMeasurements(userId)`: las más recientes de todos los tipos menos el peso, en UNA consulta (el resumen de la ficha, ADR 0108).
 *   - `saveWeight(input)`, `saveMeasurement(input)`: guardan el valor de un día en la cola. Resuelven cuando está GUARDADO en el
 *     dispositivo (sin red, espera allí y sale al volver la conexión), no cuando llegó al servidor; lanzan `local_storage` si no se
 *     pudo guardar. Un valor fuera del rango de su tipo lo rechaza el servidor (`validation`): la fila queda `failed` y se ve en la
 *     pantalla de pendientes (T6.9); el formulario ya lo valida antes.
 */
export const bodyMeasurementsRepository = {
  async weightHistory(userId: string): Promise<readonly WeightEntry[]> {
    const rows = await readHistory(userId, 'weight', WEIGHT_HISTORY_LIMIT);
    return rows.map((row) => ({ id: row.id, localDate: row.localDate, valueKg: row.value }));
  },

  async saveWeight(input: SaveWeightInput): Promise<void> {
    await enqueueSyncWrite(input.clientId, {
      entity: 'measurement',
      op: 'upsert',
      payload: {
        id: input.id,
        type: 'weight',
        local_date: input.localDate,
        value: input.valueKg,
        client_updated_at: input.clientUpdatedAt,
      },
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

  async recentMeasurements(userId: string): Promise<readonly MeasurementEntry[]> {
    const data = await execute(() =>
      getSupabase()
        .from('body_measurements')
        .select('id, type, local_date, value')
        .eq('client_id', userId)
        .neq('type', 'weight')
        .order('local_date', { ascending: false })
        .limit(RECENT_MEASUREMENTS_LIMIT),
    );
    const rows = z.array(recentRow).safeParse(data);
    if (!rows.success) {
      throw new AppError('unknown');
    }
    return rows.data.map((row) => ({
      id: row.id,
      type: row.type,
      localDate: row.local_date,
      value: row.value,
    }));
  },

  async saveMeasurement(input: SaveMeasurementInput): Promise<void> {
    await enqueueSyncWrite(input.clientId, {
      entity: 'measurement',
      op: 'upsert',
      payload: {
        id: input.id,
        type: input.type,
        local_date: input.localDate,
        value: input.value,
        client_updated_at: input.clientUpdatedAt,
      },
    });
  },
};
