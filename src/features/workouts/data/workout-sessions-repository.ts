import { z } from 'zod';

import { AppError } from '@/core/errors';
import { getSupabase } from '@/core/supabase';
import { execute } from '@/core/supabase/execute';

import { SESSION_STATUSES, type WorkoutSession } from '../domain/session';

const setRow = z.object({
  id: z.string(),
  routine_exercise_id: z.string(),
  set_index: z.number(),
  reps: z.number(),
  weight_kg: z.number().nullable(),
  rpe: z.number().nullable(),
});

const sessionRow = z.object({
  id: z.string(),
  plan_day_id: z.string(),
  local_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  status: z.enum(SESSION_STATUSES),
  // A muchos: las series del entreno (la clave foránea compuesta `(workout_log_id, client_id)` las une).
  workout_set_logs: z.array(setRow),
});

const idRow = z.object({ id: z.string() });

/** Lo que hace falta para empezar un entreno. El `id` y las horas los pone el dispositivo (ver `start`). */
export type StartSessionInput = {
  /** UUIDv7 del entreno: el mismo en cada reintento, así repetir la escritura no crea otro. */
  readonly id: string;
  readonly clientId: string;
  readonly planId: string;
  readonly planDayId: string;
  /** El día del dispositivo (`YYYY-MM-DD`). */
  readonly localDate: string;
  /** ISO 8601: cuándo empezó (el servidor acota las horas a «ahora»). */
  readonly startedAt: string;
  readonly clientUpdatedAt: string;
};

/** Lo que hace falta para guardar una serie. */
export type SaveSetInput = {
  /** UUIDv7 de la serie: el de la que ya estaba registrada (se actualiza) o uno nuevo (se crea). */
  readonly id: string;
  readonly clientId: string;
  readonly workoutLogId: string;
  readonly routineExerciseId: string;
  readonly setIndex: number;
  readonly reps: number;
  readonly weightKg: number | null;
  readonly rpe: number | null;
  readonly clientUpdatedAt: string;
};

/**
 * Los entrenos del cliente y sus series (`workout_logs` y `workout_set_logs`, T5.4, ADR 0052). Consultas directas bajo RLS, sin
 * RPC ni migración (la 008 da los permisos y los triggers: el día tiene que ser de una rutina ACTIVA del cliente y el ejercicio,
 * del día del entreno). Todo lanza `AppError` (nunca el mensaje del servidor).
 *   - `read(userId, logId)`: el entreno con todas sus series, en UNA consulta; `null` si no existe. Pide el cliente de forma
 *     explícita: la RLS también deja leer al profesional vinculado, y esta consulta no debe depender de quién la haga.
 *   - `openFor(userId, planDayId, localDate)`: el id del entreno EN CURSO de ese día de la rutina y ese día del calendario (el más
 *     reciente si hubiera varios), o `null`. Es lo que ofrece «Continuar entreno».
 *   - `start(input)`: crea el entreno en curso con un upsert por `id`: repetir la misma escritura (un reintento tras perder la
 *     respuesta) es inocua y no crea un segundo entreno.
 *   - `saveSet(input)`: guarda una serie con un upsert por `id`, NO por la clave natural `(workout_log_id, routine_exercise_id,
 *     set_index)`: con la natural, una serie que ya existe con otro id intentaría cambiar su `id` y el trigger lo rechaza («key is
 *     immutable»). Por `id`, corregir una serie es un `UPDATE` y repetir la escritura es inocua. Si otro dispositivo registró esa
 *     misma serie con otro id, da `conflict`. El plan y el nombre del ejercicio no se mandan: los copia el trigger.
 *   - `removeSet(id)`: borra una serie. Idempotente: si ya no está (otro dispositivo, un reintento) no es un error.
 */
export const workoutSessionsRepository = {
  async read(userId: string, logId: string): Promise<WorkoutSession | null> {
    const data = await execute(() =>
      getSupabase()
        .from('workout_logs')
        .select(
          'id, plan_day_id, local_date, status, workout_set_logs(id, routine_exercise_id, set_index, reps, weight_kg, rpe)',
        )
        .eq('id', logId)
        .eq('client_id', userId)
        .maybeSingle(),
    );
    if (data === null) {
      return null;
    }
    const row = sessionRow.safeParse(data);
    if (!row.success) {
      throw new AppError('unknown');
    }
    return {
      id: row.data.id,
      planDayId: row.data.plan_day_id,
      localDate: row.data.local_date,
      status: row.data.status,
      sets: row.data.workout_set_logs.map((set) => ({
        id: set.id,
        routineExerciseId: set.routine_exercise_id,
        setIndex: set.set_index,
        reps: set.reps,
        weightKg: set.weight_kg,
        rpe: set.rpe,
      })),
    };
  },

  async openFor(userId: string, planDayId: string, localDate: string): Promise<string | null> {
    const data = await execute(() =>
      getSupabase()
        .from('workout_logs')
        .select('id')
        .eq('client_id', userId)
        .eq('plan_day_id', planDayId)
        .eq('local_date', localDate)
        .eq('status', 'in_progress')
        .order('created_at', { ascending: false })
        .limit(1),
    );
    const rows = z.array(idRow).safeParse(data);
    if (!rows.success) {
      throw new AppError('unknown');
    }
    return rows.data[0]?.id ?? null;
  },

  async start(input: StartSessionInput): Promise<void> {
    await execute(() =>
      getSupabase().from('workout_logs').upsert(
        {
          id: input.id,
          client_id: input.clientId,
          plan_id: input.planId,
          plan_day_id: input.planDayId,
          local_date: input.localDate,
          status: 'in_progress',
          started_at: input.startedAt,
          client_updated_at: input.clientUpdatedAt,
        },
        { onConflict: 'id' },
      ),
    );
  },

  async saveSet(input: SaveSetInput): Promise<void> {
    await execute(() =>
      getSupabase().from('workout_set_logs').upsert(
        // @ts-expect-error El tipo generado exige plan_id y exercise_name, pero los rellena el trigger prepare_workout_set_log (no están en el GRANT de insert).
        {
          id: input.id,
          workout_log_id: input.workoutLogId,
          client_id: input.clientId,
          routine_exercise_id: input.routineExerciseId,
          set_index: input.setIndex,
          reps: input.reps,
          weight_kg: input.weightKg,
          rpe: input.rpe,
          client_updated_at: input.clientUpdatedAt,
        },
        { onConflict: 'id' },
      ),
    );
  },

  async removeSet(id: string): Promise<void> {
    await execute(() => getSupabase().from('workout_set_logs').delete().eq('id', id));
  },
};
