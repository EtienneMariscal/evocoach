import { z } from 'zod';

import { AppError, mapSupabaseError } from '@/core/errors';
import { getSupabase } from '@/core/supabase';

import { FOOD_SEARCH_LIMIT, normalizeFoodQuery, type Food } from '../domain/food';
import type { FoodInput } from '../domain/food-form';

// Los números son `numeric`, que PostgREST entrega como número JSON. `brand` y `fiber_100g` pueden ser nulos aunque los tipos
// generados de la RPC (que no distinguen la nulabilidad de las columnas devueltas) digan lo contrario.
const foodFields = {
  id: z.string(),
  name: z.string(),
  brand: z.string().nullable(),
  kcal_100g: z.number(),
  protein_100g: z.number(),
  carbs_100g: z.number(),
  fat_100g: z.number(),
  fiber_100g: z.number().nullable(),
  source: z.enum(['bedca', 'off', 'custom']),
};

/** Una fila de `search_foods`: dice si es propio con `is_own`. */
const searchRow = z.object({ ...foodFields, is_own: z.boolean() });

/** Una fila de la tabla `foods`: es propio si tiene dueño (la RLS solo deja ver el catálogo y lo propio). */
const tableRow = z.object({ ...foodFields, owner_id: z.string().nullable() });

const COLUMNS =
  'id, owner_id, name, brand, kcal_100g, protein_100g, carbs_100g, fat_100g, fiber_100g, source';

const toFood = (row: z.infer<typeof searchRow> | z.infer<typeof tableRow>): Food => ({
  id: row.id,
  name: row.name,
  brand: row.brand?.trim() ? row.brand : null,
  kcal: row.kcal_100g,
  proteinG: row.protein_100g,
  carbsG: row.carbs_100g,
  fatG: row.fat_100g,
  fiberG: row.fiber_100g,
  source: row.source,
  isOwn: 'is_own' in row ? row.is_own : row.owner_id !== null,
});

const toColumns = (input: FoodInput) => ({
  name: input.name,
  brand: input.brand,
  kcal_100g: input.kcal,
  protein_100g: input.proteinG,
  carbs_100g: input.carbsG,
  fat_100g: input.fatG,
  fiber_100g: input.fiberG,
});

/** Ejecuta una petición y devuelve sus datos, o lanza un `AppError` (nunca el mensaje del servidor). */
async function execute(
  request: () => PromiseLike<{ data: unknown; error: unknown }>,
): Promise<unknown> {
  let reply: { data: unknown; error: unknown };
  try {
    reply = await request();
  } catch (error) {
    throw mapSupabaseError(error);
  }
  if (reply.error !== null) {
    throw mapSupabaseError(reply.error);
  }
  return reply.data;
}

function parseOwnRow(data: unknown): Food {
  const row = tableRow.safeParse(data);
  if (!row.success) {
    throw new AppError('unknown');
  }
  return toFood(row.data);
}

/**
 * Los alimentos de la biblioteca del profesional. Todo lanza `AppError` (nunca el mensaje del servidor).
 *   - `search`: RPC `search_foods` (migración 015, ADR 0029): el catálogo y los propios del profesional con sesión, sin archivados,
 *     por nombre y sin distinguir tildes ni mayúsculas («pina» encuentra «Piña»); cada palabra del texto tiene que estar en el
 *     nombre, en cualquier orden. Los que EMPIEZAN por la primera palabra van antes, y a igualdad los propios. Un texto vacío
 *     lista los primeros alimentos por orden alfabético (propios antes que los del catálogo).
 *   - `get`, `create`, `update` (T4.3, ADR 0030): consultas directas bajo RLS a `foods`. Solo se crean y se editan alimentos
 *     PROPIOS (`source` `custom`, que es el valor por defecto y la columna no se puede escribir; el dueño es quien tiene sesión).
 *     `update` de un alimento que no es suyo (o no existe, o es del catálogo) no toca ninguna fila: `not_found`.
 */
export const foodsRepository = {
  async search(query: string, limit: number = FOOD_SEARCH_LIMIT): Promise<readonly Food[]> {
    const data = await execute(() =>
      getSupabase().rpc('search_foods', { p_query: normalizeFoodQuery(query), p_limit: limit }),
    );
    const rows = z.array(searchRow).safeParse(data);
    if (!rows.success) {
      throw new AppError('unknown');
    }
    return rows.data.map(toFood);
  },

  /** Un alimento por su id (el catálogo o uno propio), o `null` si no existe o no se ve. */
  async get(id: string): Promise<Food | null> {
    const data = await execute(() =>
      getSupabase().from('foods').select(COLUMNS).eq('id', id).maybeSingle(),
    );
    return data === null ? null : parseOwnRow(data);
  },

  /** Crea un alimento propio de `ownerId` (quien tiene sesión: la política exige `owner_id = auth.uid()`). */
  async create(ownerId: string, input: FoodInput): Promise<Food> {
    const data = await execute(() =>
      getSupabase()
        .from('foods')
        .insert({ owner_id: ownerId, ...toColumns(input) })
        .select(COLUMNS)
        .single(),
    );
    return parseOwnRow(data);
  },

  /** Guarda los cambios de un alimento propio. */
  async update(id: string, input: FoodInput): Promise<Food> {
    const data = await execute(() =>
      getSupabase().from('foods').update(toColumns(input)).eq('id', id).select(COLUMNS).single(),
    );
    return parseOwnRow(data);
  },
};
