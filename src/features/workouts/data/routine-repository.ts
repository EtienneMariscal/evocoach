import { z } from 'zod';

import { AppError } from '@/core/errors';
import { getSupabase } from '@/core/supabase';
import { execute } from '@/core/supabase/execute';
import { toLocalDate } from '@/core/utils/local-date';

import { safeVideoUrl, sortWorkoutDays, type WorkoutPlan } from '../domain/routine';

const catalogRow = z.object({
  muscle_group: z.string().nullable(),
  equipment: z.string().nullable(),
  instructions: z.string().nullable(),
  video_url: z.string().nullable(),
});

const exerciseRow = z.object({
  id: z.string(),
  position: z.number(),
  exercise_name: z.string(),
  sets: z.number(),
  reps_min: z.number(),
  reps_max: z.number(),
  rest_seconds: z.number().nullable(),
  target_rpe: z.number().nullable(),
  notes: z.string().nullable(),
  // A uno: el objeto del catálogo, o `null` (ejercicio borrado del catálogo, o que la RLS no deja leer).
  exercises: catalogRow.nullable(),
});

const dayRow = z.object({
  id: z.string(),
  position: z.number(),
  name: z.string().nullable(),
  weekdays: z.array(z.number()).nullable(),
  routine_exercises: z.array(exerciseRow),
});

const planRow = z.object({
  id: z.string(),
  name: z.string(),
  starts_on: z.string().nullable(),
  published_at: z.string(),
  plan_days: z.array(dayRow),
});

const EXERCISE_COLUMNS =
  'id, position, exercise_name, sets, reps_min, reps_max, rest_seconds, target_rpe, notes, exercises(muscle_group, equipment, instructions, video_url)';
// Una sola consulta con todo embebido, y solo las columnas que enseña el entreno: no `updated_at` (el cliente no edita).
const ACTIVE_ROUTINE_COLUMNS = `id, name, starts_on, published_at, plan_days(id, position, name, weekdays, routine_exercises(${EXERCISE_COLUMNS}))`;

/**
 * Lo que el cliente lee de su rutina vigente (T5.3, ADR 0049). Todo lanza `AppError` (nunca el mensaje del servidor).
 *   - `activeRoutine(userId)`: la rutina ACTIVA del cliente con sus días y ejercicios, en UNA consulta; `null` si no tiene. Pide
 *     `status = active` de forma explícita: la RLS también deja leer al cliente los planes ARCHIVADOS (su histórico), y un
 *     borrador no lo ve nunca (migración 005). Pide también el cliente y el tipo, como `activeDiet`. La base garantiza una sola
 *     rutina activa por cliente (índice único parcial). Los días y los ejercicios salen por `position`. El ejercicio del catálogo
 *     (grupo, material, instrucciones, vídeo) se lee embebido: el cliente solo puede leer los de sus planes publicados
 *     (`exercises_select_plan_client`), y el enlace del vídeo solo pasa si es `https://` (`safeVideoUrl`).
 */
export const routineRepository = {
  async activeRoutine(userId: string): Promise<WorkoutPlan | null> {
    const data = await execute(() =>
      getSupabase()
        .from('plans')
        .select(ACTIVE_ROUTINE_COLUMNS)
        .eq('client_id', userId)
        .eq('kind', 'routine')
        .eq('status', 'active')
        .maybeSingle(),
    );
    if (data === null) {
      return null;
    }
    const row = planRow.safeParse(data);
    if (!row.success) {
      throw new AppError('unknown');
    }
    const published = new Date(row.data.published_at);
    if (Number.isNaN(published.getTime())) {
      throw new AppError('unknown');
    }
    return {
      id: row.data.id,
      name: row.data.name,
      startsOn: row.data.starts_on,
      publishedOn: toLocalDate(published),
      days: sortWorkoutDays(
        row.data.plan_days.map((day) => ({
          id: day.id,
          position: day.position,
          name: day.name,
          weekdays: day.weekdays ?? [],
          exercises: day.routine_exercises.map((exercise) => ({
            id: exercise.id,
            position: exercise.position,
            name: exercise.exercise_name,
            sets: exercise.sets,
            repsMin: exercise.reps_min,
            repsMax: exercise.reps_max,
            restSeconds: exercise.rest_seconds,
            targetRpe: exercise.target_rpe,
            notes: exercise.notes,
            info:
              exercise.exercises === null
                ? null
                : {
                    muscleGroup: exercise.exercises.muscle_group,
                    equipment: exercise.exercises.equipment,
                    instructions: exercise.exercises.instructions,
                    videoUrl: safeVideoUrl(exercise.exercises.video_url),
                  },
          })),
        })),
      ),
    };
  },
};
