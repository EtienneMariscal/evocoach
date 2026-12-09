import { z } from 'zod';

import { AppError } from '@/core/errors';
import { getSupabase } from '@/core/supabase';
import { execute } from '@/core/supabase/execute';
import { enqueueSyncWrite } from '@/core/offline';

import {
  COMPLETION_STATUSES,
  type MealCompletion,
  type MealMark,
} from '../domain/meal-completions';

const completionRow = z.object({
  id: z.string(),
  meal_id: z.string(),
  status: z.enum(COMPLETION_STATUSES),
});

const markRow = z.object({
  meal_id: z.string(),
  local_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  status: z.enum(COMPLETION_STATUSES),
});

/** Lo que hace falta para marcar una comida como hecha. El `id` y la hora los pone el dispositivo (ver `markDone`). */
export type MarkMealDoneInput = {
  /** UUIDv7 de la marca: el de la que ya había (se actualiza) o uno nuevo (se crea). Es la clave de idempotencia del envío. */
  readonly id: string;
  readonly clientId: string;
  readonly mealId: string;
  /** El día del dispositivo (`YYYY-MM-DD`). */
  readonly localDate: string;
  /** ISO 8601: cuándo lo marcó el cliente (el servidor la acota a «ahora»). */
  readonly clientUpdatedAt: string;
};

/** Lo que hace falta para quitar la marca de una comida: la clave natural del registro (comida y día) y la hora del toque. */
export type UnmarkMealInput = {
  readonly clientId: string;
  readonly mealId: string;
  readonly localDate: string;
  readonly clientUpdatedAt: string;
};

/**
 * Lo que el cliente marca de las comidas de su dieta (T5.2, ADR 0048; escritura por la outbox desde T6.6, ADR 0002). Las lecturas son
 * consultas directas bajo RLS; las escrituras GUARDAN la operación en la cola del dispositivo y la mandan a las RPC de la migración
 * 022 (`upsert_meal_completion` y `delete_meal_completion`), con último escritor gana por la clave natural `(cliente, comida, día)`.
 * Todo lanza `AppError` (nunca el mensaje del servidor).
 *   - `forDate(userId, localDate)`: las marcas de ese día (una por comida como mucho). Pide el cliente de forma explícita: la
 *     RLS también deja leer al profesional vinculado, y esta consulta no debe depender de quién la haga.
 *   - `forPeriod(userId, from, to)` (T5.9, ADR 0056): las marcas de los días `from` a `to` (los dos incluidos), cada una con su día,
 *     en UNA consulta: es lo que la vista semanal y la adherencia cuentan. Mismo cliente explícito que `forDate`.
 *   - `markDone(input)`: guarda «hecha» en la cola. Resuelve cuando está GUARDADA en el dispositivo (sin red, espera allí y sale al
 *     volver la conexión), no cuando llegó al servidor; lanza `local_storage` si no se pudo guardar. Repetirla es inocuo (la RPC es
 *     idempotente) y si otro dispositivo creó la misma comida y día con otro id queda UNA fila con el primer id. El plan no se
 *     manda: la RPC lo saca de la comida.
 *   - `unmark(input)`: la desmarca (la RPC borra por la clave natural, sin id). Idempotente: si ya no está no es un error.
 * Un rechazo definitivo del servidor (p. ej. el profesional publicó otro plan, `plan_archived`) NO llega aquí: deja la fila en
 * `failed` y se ve en la pantalla de pendientes (T6.9).
 */
export const mealCompletionsRepository = {
  async forDate(userId: string, localDate: string): Promise<readonly MealCompletion[]> {
    const data = await execute(() =>
      getSupabase()
        .from('meal_completions')
        .select('id, meal_id, status')
        .eq('client_id', userId)
        .eq('local_date', localDate),
    );
    const rows = z.array(completionRow).safeParse(data);
    if (!rows.success) {
      throw new AppError('unknown');
    }
    return rows.data.map((row) => ({ id: row.id, mealId: row.meal_id, status: row.status }));
  },

  async forPeriod(userId: string, from: string, to: string): Promise<readonly MealMark[]> {
    const data = await execute(() =>
      getSupabase()
        .from('meal_completions')
        .select('meal_id, local_date, status')
        .eq('client_id', userId)
        .gte('local_date', from)
        .lte('local_date', to),
    );
    const rows = z.array(markRow).safeParse(data);
    if (!rows.success) {
      throw new AppError('unknown');
    }
    return rows.data.map((row) => ({
      mealId: row.meal_id,
      localDate: row.local_date,
      status: row.status,
    }));
  },

  async markDone(input: MarkMealDoneInput): Promise<void> {
    await enqueueSyncWrite(input.clientId, {
      entity: 'meal_completion',
      op: 'upsert',
      payload: {
        id: input.id,
        meal_id: input.mealId,
        local_date: input.localDate,
        status: 'done',
        client_updated_at: input.clientUpdatedAt,
      },
    });
  },

  async unmark(input: UnmarkMealInput): Promise<void> {
    await enqueueSyncWrite(input.clientId, {
      entity: 'meal_completion',
      op: 'delete',
      payload: {
        meal_id: input.mealId,
        local_date: input.localDate,
        client_updated_at: input.clientUpdatedAt,
      },
    });
  },
};
