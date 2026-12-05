import { z } from 'zod';

import { AppError } from '@/core/errors';
import { getSupabase } from '@/core/supabase';
import { execute } from '@/core/supabase/execute';
import { toLocalDate } from '@/core/utils/local-date';

import { MEAL_TYPES, sortTodayDays, type TodayPlan } from '../domain/today-plan';

const itemRow = z.object({
  id: z.string(),
  position: z.number(),
  food_name: z.string(),
  quantity_g: z.number(),
  kcal: z.number(),
  protein_g: z.number(),
  carbs_g: z.number(),
  fat_g: z.number(),
  fiber_g: z.number().nullable(),
});

const mealRow = z.object({
  id: z.string(),
  position: z.number(),
  meal_type: z.enum(MEAL_TYPES),
  label: z.string().nullable(),
  diet_meal_items: z.array(itemRow),
});

const dayRow = z.object({
  id: z.string(),
  position: z.number(),
  name: z.string().nullable(),
  weekdays: z.array(z.number()).nullable(),
  diet_meals: z.array(mealRow),
});

const planRow = z.object({
  id: z.string(),
  name: z.string(),
  starts_on: z.string().nullable(),
  published_at: z.string(),
  plan_days: z.array(dayRow),
});

const ITEM_COLUMNS =
  'id, position, food_name, quantity_g, kcal, protein_g, carbs_g, fat_g, fiber_g';
// Una sola consulta con todo embebido, y solo las columnas que enseña «Hoy»: no `updated_at` (el cliente no edita) ni el alimento
// del catálogo (que ni siquiera puede leer: el plan lleva la copia).
const ACTIVE_DIET_COLUMNS = `id, name, starts_on, published_at, plan_days(id, position, name, weekdays, diet_meals(id, position, meal_type, label, diet_meal_items(${ITEM_COLUMNS})))`;

/**
 * Lo que el cliente lee de su dieta vigente (T5.1, ADR 0045). Todo lanza `AppError` (nunca el mensaje del servidor).
 *   - `activeDiet(userId)`: la dieta ACTIVA del cliente con sus días, comidas y alimentos, en UNA consulta; `null` si no tiene. Pide
 *     `status = active` de forma explícita: la RLS también deja leer al cliente los planes ARCHIVADOS (su histórico), y un borrador
 *     no lo ve nunca (migración 005). Pide también el cliente y el tipo: un cliente solo ve planes suyos, pero la consulta no debe
 *     depender de eso para no traer otra cosa. La base garantiza una sola dieta activa por cliente (índice único parcial).
 *     Los días, comidas y alimentos salen por `position`, y el día de publicación es el del DISPOSITIVO (de ahí cuenta la rotación
 *     de días si el plan no tiene fecha de inicio).
 */
export const todayRepository = {
  async activeDiet(userId: string): Promise<TodayPlan | null> {
    const data = await execute(() =>
      getSupabase()
        .from('plans')
        .select(ACTIVE_DIET_COLUMNS)
        .eq('client_id', userId)
        .eq('kind', 'diet')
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
      days: sortTodayDays(
        row.data.plan_days.map((day) => ({
          id: day.id,
          position: day.position,
          name: day.name,
          weekdays: day.weekdays ?? [],
          meals: day.diet_meals.map((meal) => ({
            id: meal.id,
            position: meal.position,
            mealType: meal.meal_type,
            label: meal.label,
            items: meal.diet_meal_items.map((item) => ({
              id: item.id,
              position: item.position,
              foodName: item.food_name,
              quantityG: item.quantity_g,
              kcal: item.kcal,
              proteinG: item.protein_g,
              carbsG: item.carbs_g,
              fatG: item.fat_g,
              fiberG: item.fiber_g,
            })),
          })),
        })),
      ),
    };
  },
};
