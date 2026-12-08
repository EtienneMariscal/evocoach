import { z } from 'zod';

import { AppError } from '@/core/errors';
import { getSupabase } from '@/core/supabase';
import { execute } from '@/core/supabase/execute';

import { WORKOUT_HISTORY_LIMIT, type WorkoutHistoryEntry } from '../domain/history';
import type { PastWorkout } from '../domain/last-time';
import { SESSION_STATUSES, type WorkoutSession } from '../domain/session';

/** Cuántos entrenos terminados de un día se miran para la «última vez» de cada ejercicio (los más recientes). */
export const RECENT_WORKOUTS_LIMIT = 5;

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
  started_at: z.string().nullable(),
  finished_at: z.string().nullable(),
  // A muchos: las series del entreno (la clave foránea compuesta `(workout_log_id, client_id)` las une).
  workout_set_logs: z.array(setRow),
});

const idRow = z.object({ id: z.string() });

const dayRow = z.object({ local_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) });

const pastRow = z.object({
  id: z.string(),
  local_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  workout_set_logs: z.array(
    z.object({
      routine_exercise_id: z.string(),
      set_index: z.number(),
      reps: z.number(),
      weight_kg: z.number().nullable(),
    }),
  ),
});

const historyRow = z.object({
  id: z.string(),
  plan_day_id: z.string(),
  local_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  started_at: z.string().nullable(),
  finished_at: z.string().nullable(),
  // Solo los ids de las series: de ahí sale cuántas hay, sin traer su contenido.
  workout_set_logs: z.array(idRow),
});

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

/** Lo que hace falta para terminar un entreno. La hora la pone el dispositivo (ver `finish`). */
export type FinishSessionInput = {
  readonly id: string;
  readonly clientId: string;
  /** ISO 8601: cuándo terminó, ya acotada a las 24 h que admite la base (`finishTime`). */
  readonly finishedAt: string;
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
 *   - `finish(input)` (T5.5, ADR 0054): pasa el entreno a `completed` con su hora de fin. Es un `UPDATE` de ese entreno (con solo las
 *     columnas que cambian) y NO filtra por estado: repetir la misma escritura (un reintento tras perder la respuesta) es inocuo. Sin
 *     fila tocada (borrado desde otro dispositivo) es `not_found`; una rutina ya archivada lo rechaza la RLS (`forbidden`).
 *   - `discard(id)`: borra un entreno EN CURSO y, en cascada, sus series. Idempotente, y no toca uno ya terminado.
 *   - `recentCompleted(userId, planDayId)`: los últimos entrenos TERMINADOS de ese día de la rutina con sus series (en UNA consulta),
 *     del más reciente al más antiguo: de ahí sale la «última vez» de cada ejercicio.
 *   - `history(clientId)` (T5.8, ADR 0055): los últimos `WORKOUT_HISTORY_LIMIT` entrenos TERMINADOS del cliente, de cualquier día de
 *     la rutina y de cualquier rutina, del más reciente al más antiguo, con cuántas series tiene cada uno (UNA consulta, sin traer
 *     las series). Pide el cliente de forma explícita: la RLS también deja leer al profesional vinculado, así que la ficha del
 *     cliente (T5.10) la reutiliza con el id del cliente.
 *   - `completedDays(clientId, from, to)` (T5.9, ADR 0056): el día (`YYYY-MM-DD`) de cada entreno TERMINADO entre `from` y `to` (los dos
 *     incluidos), uno por entreno (puede repetirse un día). Es lo que la vista semanal y la adherencia cuentan: nada más que el día.
 */
export const workoutSessionsRepository = {
  async read(userId: string, logId: string): Promise<WorkoutSession | null> {
    const data = await execute(() =>
      getSupabase()
        .from('workout_logs')
        .select(
          'id, plan_day_id, local_date, status, started_at, finished_at, workout_set_logs(id, routine_exercise_id, set_index, reps, weight_kg, rpe)',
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
      startedAt: row.data.started_at,
      finishedAt: row.data.finished_at,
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

  async finish(input: FinishSessionInput): Promise<void> {
    const data = await execute(() =>
      getSupabase()
        .from('workout_logs')
        .update({
          status: 'completed',
          finished_at: input.finishedAt,
          client_updated_at: input.clientUpdatedAt,
        })
        .eq('id', input.id)
        .eq('client_id', input.clientId)
        .select('id'),
    );
    const rows = z.array(idRow).safeParse(data);
    if (!rows.success) {
      throw new AppError('unknown');
    }
    if (rows.data.length === 0) {
      throw new AppError('not_found');
    }
  },

  async discard(id: string): Promise<void> {
    await execute(() =>
      getSupabase().from('workout_logs').delete().eq('id', id).eq('status', 'in_progress'),
    );
  },

  async recentCompleted(userId: string, planDayId: string): Promise<readonly PastWorkout[]> {
    const data = await execute(() =>
      getSupabase()
        .from('workout_logs')
        .select('id, local_date, workout_set_logs(routine_exercise_id, set_index, reps, weight_kg)')
        .eq('client_id', userId)
        .eq('plan_day_id', planDayId)
        .eq('status', 'completed')
        .order('local_date', { ascending: false })
        .order('finished_at', { ascending: false })
        .limit(RECENT_WORKOUTS_LIMIT),
    );
    const rows = z.array(pastRow).safeParse(data);
    if (!rows.success) {
      throw new AppError('unknown');
    }
    return rows.data.map((row) => ({
      id: row.id,
      localDate: row.local_date,
      sets: row.workout_set_logs.map((set) => ({
        routineExerciseId: set.routine_exercise_id,
        setIndex: set.set_index,
        reps: set.reps,
        weightKg: set.weight_kg,
      })),
    }));
  },

  async completedDays(clientId: string, from: string, to: string): Promise<readonly string[]> {
    const data = await execute(() =>
      getSupabase()
        .from('workout_logs')
        .select('local_date')
        .eq('client_id', clientId)
        .eq('status', 'completed')
        .gte('local_date', from)
        .lte('local_date', to),
    );
    const rows = z.array(dayRow).safeParse(data);
    if (!rows.success) {
      throw new AppError('unknown');
    }
    return rows.data.map((row) => row.local_date);
  },

  async history(clientId: string): Promise<readonly WorkoutHistoryEntry[]> {
    const data = await execute(() =>
      getSupabase()
        .from('workout_logs')
        .select('id, plan_day_id, local_date, started_at, finished_at, workout_set_logs(id)')
        .eq('client_id', clientId)
        .eq('status', 'completed')
        .order('local_date', { ascending: false })
        .order('finished_at', { ascending: false })
        .limit(WORKOUT_HISTORY_LIMIT),
    );
    const rows = z.array(historyRow).safeParse(data);
    if (!rows.success) {
      throw new AppError('unknown');
    }
    return rows.data.map((row) => ({
      id: row.id,
      planDayId: row.plan_day_id,
      localDate: row.local_date,
      startedAt: row.started_at,
      finishedAt: row.finished_at,
      setCount: row.workout_set_logs.length,
    }));
  },
};
