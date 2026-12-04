import { z } from 'zod';

import { AppError } from '@/core/errors';
import { getSupabase } from '@/core/supabase';
import { execute } from '@/core/supabase/execute';

import { MEAL_TYPES, nextPosition, sortDays, type PlanStructure } from '../domain/plan-structure';
import type { DayInput, MealInput } from '../domain/structure-forms';
import { PLAN_COLUMNS, planRow, toPlanSummary } from './plan-row';

const mealRow = z.object({
  id: z.string(),
  position: z.number(),
  meal_type: z.enum(MEAL_TYPES),
  label: z.string().nullable(),
});

const dayRow = z.object({
  id: z.string(),
  position: z.number(),
  name: z.string().nullable(),
  diet_meals: z.array(mealRow),
});

const structureRow = planRow.extend({ plan_days: z.array(dayRow) });

const positionRows = z.array(z.object({ position: z.number() }));

/**
 * La estructura de un plan de dieta (T4.8, ADR 0035): el plan, sus días y las comidas de cada día, bajo RLS. Todo lanza `AppError`
 * (nunca el mensaje del servidor).
 *   - `read(planId)`: una sola consulta con los días y las comidas embebidos; `null` si el plan no existe o no es suyo (la RLS no
 *     distingue los casos).
 *   - `addDay` / `addMeal`: añaden AL FINAL (posición = la mayor + 1, leída justo antes para no usar una caché vieja). El plan y el
 *     tipo de plan los comprueban la RLS y el trigger de la migración 005: una comida solo cuelga de un plan de dieta.
 */
export const structureRepository = {
  async read(planId: string): Promise<PlanStructure | null> {
    const data = await execute(() =>
      getSupabase()
        .from('plans')
        .select(
          `${PLAN_COLUMNS}, plan_days(id, position, name, diet_meals(id, position, meal_type, label))`,
        )
        .eq('id', planId)
        .maybeSingle(),
    );
    if (data === null) {
      return null;
    }
    const row = structureRow.safeParse(data);
    if (!row.success) {
      throw new AppError('unknown');
    }
    return {
      plan: toPlanSummary(row.data),
      days: sortDays(
        row.data.plan_days.map((day) => ({
          id: day.id,
          position: day.position,
          name: day.name,
          meals: day.diet_meals.map((meal) => ({
            id: meal.id,
            position: meal.position,
            mealType: meal.meal_type,
            label: meal.label,
          })),
        })),
      ),
    };
  },

  async addDay(planId: string, input: DayInput): Promise<void> {
    const last = await execute(() =>
      getSupabase()
        .from('plan_days')
        .select('position')
        .eq('plan_id', planId)
        .order('position', { ascending: false })
        .limit(1),
    );
    const positions = positionRows.safeParse(last);
    if (!positions.success) {
      throw new AppError('unknown');
    }
    await execute(() =>
      getSupabase()
        .from('plan_days')
        .insert({
          plan_id: planId,
          position: nextPosition(positions.data.map((row) => row.position)),
          name: input.name,
        }),
    );
  },

  async addMeal(dayId: string, input: MealInput): Promise<void> {
    const last = await execute(() =>
      getSupabase()
        .from('diet_meals')
        .select('position')
        .eq('plan_day_id', dayId)
        .order('position', { ascending: false })
        .limit(1),
    );
    const positions = positionRows.safeParse(last);
    if (!positions.success) {
      throw new AppError('unknown');
    }
    const meal = {
      plan_day_id: dayId,
      position: nextPosition(positions.data.map((row) => row.position)),
      meal_type: input.mealType,
      label: input.label,
    };
    await execute(() =>
      getSupabase()
        .from('diet_meals')
        // @ts-expect-error El tipo generado exige `plan_id`, pero lo rellena el trigger fill_diet_meal_plan (no está en el GRANT de insert).
        .insert(meal),
    );
  },
};
