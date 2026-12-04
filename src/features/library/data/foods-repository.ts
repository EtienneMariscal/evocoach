import { z } from 'zod';

import { AppError, mapSupabaseError } from '@/core/errors';
import { getSupabase } from '@/core/supabase';

import { FOOD_SEARCH_LIMIT, normalizeFoodQuery, type Food } from '../domain/food';

// `search_foods` devuelve `numeric`, que PostgREST entrega como número JSON. `brand` y `fiber_100g` pueden ser nulos aunque los tipos
// generados de la RPC (que no distinguen la nulabilidad de las columnas devueltas) digan lo contrario.
const foodRow = z.object({
  id: z.string(),
  name: z.string(),
  brand: z.string().nullable(),
  kcal_100g: z.number(),
  protein_100g: z.number(),
  carbs_100g: z.number(),
  fat_100g: z.number(),
  fiber_100g: z.number().nullable(),
  source: z.enum(['bedca', 'off', 'custom']),
  is_own: z.boolean(),
});

const toFood = (row: z.infer<typeof foodRow>): Food => ({
  id: row.id,
  name: row.name,
  brand: row.brand?.trim() ? row.brand : null,
  kcal: row.kcal_100g,
  proteinG: row.protein_100g,
  carbsG: row.carbs_100g,
  fatG: row.fat_100g,
  fiberG: row.fiber_100g,
  source: row.source,
  isOwn: row.is_own,
});

/**
 * Los alimentos de la biblioteca del profesional. Lanza `AppError` (nunca el mensaje del servidor).
 *   - `search`: RPC `search_foods` (migración 015, ADR 0029): el catálogo y los propios del profesional con sesión, sin archivados,
 *     por nombre y sin distinguir tildes ni mayúsculas («pina» encuentra «Piña»); cada palabra del texto tiene que estar en el
 *     nombre, en cualquier orden. Los que EMPIEZAN por la primera palabra van antes, y a igualdad los propios. Un texto vacío
 *     lista los primeros alimentos por orden alfabético (propios antes que los del catálogo).
 */
export const foodsRepository = {
  async search(query: string, limit: number = FOOD_SEARCH_LIMIT): Promise<readonly Food[]> {
    let reply: { data: unknown; error: unknown };
    try {
      reply = await getSupabase().rpc('search_foods', {
        p_query: normalizeFoodQuery(query),
        p_limit: limit,
      });
    } catch (error) {
      throw mapSupabaseError(error);
    }
    if (reply.error !== null) {
      throw mapSupabaseError(reply.error);
    }
    const rows = z.array(foodRow).safeParse(reply.data);
    if (!rows.success) {
      throw new AppError('unknown');
    }
    return rows.data.map(toFood);
  },
};
