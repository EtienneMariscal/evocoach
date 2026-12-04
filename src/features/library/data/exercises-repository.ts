import { z } from 'zod';

import { AppError } from '@/core/errors';
import { getSupabase } from '@/core/supabase';

import { EXERCISE_SEARCH_LIMIT, normalizeExerciseQuery, type Exercise } from '../domain/exercise';
import type { ExerciseInput } from '../domain/exercise-form';
import { execute } from '@/core/supabase/execute';

// `muscle_group`, `equipment`, `instructions` y `video_url` pueden ser nulos aunque los tipos generados de la RPC (que no
// distinguen la nulabilidad de las columnas devueltas) digan lo contrario.
const exerciseFields = {
  id: z.string(),
  name: z.string(),
  muscle_group: z.string().nullable(),
  equipment: z.string().nullable(),
  instructions: z.string().nullable(),
  video_url: z.string().nullable(),
  source: z.enum(['seed', 'custom']),
};

/** Una fila de `search_exercises`: dice si es propio con `is_own`. */
const searchRow = z.object({ ...exerciseFields, is_own: z.boolean() });

/** Una fila de la tabla `exercises`: es propio si tiene dueño (la RLS solo deja ver el catálogo y lo propio). */
const tableRow = z.object({ ...exerciseFields, owner_id: z.string().nullable() });

const COLUMNS = 'id, owner_id, name, muscle_group, equipment, instructions, video_url, source';

const toExercise = (row: z.infer<typeof searchRow> | z.infer<typeof tableRow>): Exercise => ({
  id: row.id,
  name: row.name,
  muscleGroup: row.muscle_group?.trim() ? row.muscle_group : null,
  equipment: row.equipment?.trim() ? row.equipment : null,
  instructions: row.instructions?.trim() ? row.instructions : null,
  videoUrl: row.video_url?.trim() ? row.video_url : null,
  source: row.source,
  isOwn: 'is_own' in row ? row.is_own : row.owner_id !== null,
});

const toColumns = (input: ExerciseInput) => ({
  name: input.name,
  muscle_group: input.muscleGroup,
  equipment: input.equipment,
  instructions: input.instructions,
  video_url: input.videoUrl,
});

function parseOwnRow(data: unknown): Exercise {
  const row = tableRow.safeParse(data);
  if (!row.success) {
    throw new AppError('unknown');
  }
  return toExercise(row.data);
}

/**
 * Los ejercicios de la biblioteca del profesional (T4.5, ADR 0032). Todo lanza `AppError` (nunca el mensaje del servidor).
 *   - `search`: RPC `search_exercises` (migración 016): el catálogo y los propios del profesional con sesión, sin archivados, por
 *     nombre o grupo muscular, sin distinguir tildes ni mayúsculas y con todas las palabras del texto en cualquier orden. Los que
 *     EMPIEZAN por la primera palabra van antes, y a igualdad los propios.
 *   - `get`, `create`, `update`: consultas directas bajo RLS a `exercises`. Solo se crean y se editan ejercicios PROPIOS
 *     (`source` `custom`, que es el valor por defecto y la columna no se puede escribir; el dueño es quien tiene sesión).
 *     `update` de uno que no es suyo (o no existe, o es del catálogo) no toca ninguna fila: `not_found`.
 */
export const exercisesRepository = {
  async search(query: string, limit: number = EXERCISE_SEARCH_LIMIT): Promise<readonly Exercise[]> {
    const data = await execute(() =>
      getSupabase().rpc('search_exercises', {
        p_query: normalizeExerciseQuery(query),
        p_limit: limit,
      }),
    );
    const rows = z.array(searchRow).safeParse(data);
    if (!rows.success) {
      throw new AppError('unknown');
    }
    return rows.data.map(toExercise);
  },

  /** Un ejercicio por su id (el catálogo o uno propio), o `null` si no existe o no se ve. */
  async get(id: string): Promise<Exercise | null> {
    const data = await execute(() =>
      getSupabase().from('exercises').select(COLUMNS).eq('id', id).maybeSingle(),
    );
    return data === null ? null : parseOwnRow(data);
  },

  /** Crea un ejercicio propio de `ownerId` (quien tiene sesión: la política exige `owner_id = auth.uid()`). */
  async create(ownerId: string, input: ExerciseInput): Promise<Exercise> {
    const data = await execute(() =>
      getSupabase()
        .from('exercises')
        .insert({ owner_id: ownerId, ...toColumns(input) })
        .select(COLUMNS)
        .single(),
    );
    return parseOwnRow(data);
  },

  /** Guarda los cambios de un ejercicio propio. */
  async update(id: string, input: ExerciseInput): Promise<Exercise> {
    const data = await execute(() =>
      getSupabase()
        .from('exercises')
        .update(toColumns(input))
        .eq('id', id)
        .select(COLUMNS)
        .single(),
    );
    return parseOwnRow(data);
  },
};
