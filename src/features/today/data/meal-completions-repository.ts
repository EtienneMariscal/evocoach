import { z } from 'zod';

import { AppError } from '@/core/errors';
import { getSupabase } from '@/core/supabase';
import { execute } from '@/core/supabase/execute';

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
  /** UUIDv7 de la fila: el de la marca que ya había (se actualiza) o uno nuevo (se crea). */
  readonly id: string;
  readonly clientId: string;
  readonly planId: string;
  readonly mealId: string;
  /** El día del dispositivo (`YYYY-MM-DD`). */
  readonly localDate: string;
  /** ISO 8601: cuándo lo marcó el cliente (el servidor la acota a «ahora»). */
  readonly clientUpdatedAt: string;
};

/**
 * Lo que el cliente marca de las comidas de su dieta (T5.2, ADR 0048). Consultas directas bajo RLS, sin RPC ni migración (la
 * 008 ya da los permisos y el trigger que comprueba que la comida es del plan activo del cliente). Todo lanza `AppError`
 * (nunca el mensaje del servidor).
 *   - `forDate(userId, localDate)`: las marcas de ese día (una por comida como mucho). Pide el cliente de forma explícita: la
 *     RLS también deja leer al profesional vinculado, y esta consulta no debe depender de quién la haga.
 *   - `forPeriod(userId, from, to)` (T5.9, ADR 0056): las marcas de los días `from` a `to` (los dos incluidos), cada una con su día,
 *     en UNA consulta: es lo que la vista semanal y la adherencia cuentan. Mismo cliente explícito que `forDate`.
 *   - `markDone(input)`: marca la comida como hecha con un upsert por `id`, NO por la clave natural `(client_id, meal_id,
 *     local_date)`: con la natural, una fila que ya existe con otro id intentaría cambiar su `id` y el trigger lo rechaza
 *     («key is immutable»). Por `id`, repetir la misma escritura es inocua (reintentos) y actualizar una marca conocida (p. ej.
 *     omitida → hecha) también. Si otro dispositivo creó la misma comida y día con otro id, da `conflict` (clave natural).
 *   - `unmark(id)`: la desmarca borrando la fila. Idempotente: si ya no está (otro dispositivo, un reintento) no es un error.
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
    await execute(() =>
      getSupabase().from('meal_completions').upsert(
        {
          id: input.id,
          client_id: input.clientId,
          plan_id: input.planId,
          meal_id: input.mealId,
          local_date: input.localDate,
          status: 'done',
          client_updated_at: input.clientUpdatedAt,
        },
        { onConflict: 'id' },
      ),
    );
  },

  async unmark(id: string): Promise<void> {
    await execute(() => getSupabase().from('meal_completions').delete().eq('id', id));
  },
};
