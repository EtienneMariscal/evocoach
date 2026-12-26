import { z } from 'zod';

import { AppError } from '@/core/errors';
import { getSupabase } from '@/core/supabase';
import { execute } from '@/core/supabase/execute';
import { WEEKDAYS } from '@/core/utils/local-date';

import type { DietTargets } from '../domain/diet-targets';
import type { ItemInput } from '../domain/item-form';
import { MEAL_TYPES, nextPosition, sortDays, type PlanStructure } from '../domain/plan-structure';
import type { RoutineDetails, RoutineExerciseInput } from '../domain/routine-form';
import type { DayEdit, DayInput, MealInput } from '../domain/structure-forms';
import { PLAN_COLUMNS, planRow, toPlanSummary } from './plan-row';

const itemRow = z.object({
  id: z.string(),
  position: z.number(),
  food_id: z.string().nullable(),
  food_name: z.string(),
  quantity_g: z.number(),
  kcal: z.number(),
  protein_g: z.number(),
  carbs_g: z.number(),
  fat_g: z.number(),
  fiber_g: z.number().nullable(),
  updated_at: z.string(),
});

const mealRow = z.object({
  id: z.string(),
  position: z.number(),
  meal_type: z.enum(MEAL_TYPES),
  label: z.string().nullable(),
  updated_at: z.string(),
  diet_meal_items: z.array(itemRow),
});

const exerciseRow = z.object({
  id: z.string(),
  position: z.number(),
  exercise_id: z.string().nullable(),
  exercise_name: z.string(),
  sets: z.number(),
  reps_min: z.number(),
  reps_max: z.number(),
  rest_seconds: z.number().nullable(),
  target_rpe: z.number().nullable(),
  notes: z.string().nullable(),
  updated_at: z.string(),
});

const ITEM_COLUMNS =
  'id, position, food_id, food_name, quantity_g, kcal, protein_g, carbs_g, fat_g, fiber_g, updated_at';
const EXERCISE_COLUMNS =
  'id, position, exercise_id, exercise_name, sets, reps_min, reps_max, rest_seconds, target_rpe, notes, updated_at';
const TARGET_COLUMNS = 'kcal_target, protein_target_g, carbs_target_g, fat_target_g';
// Los dos embebidos de cada día: un plan solo tiene lo de su tipo (comidas en una dieta, ejercicios en una rutina) y el otro
// sale como lista vacía, así que una sola consulta vale para los dos.
const STRUCTURE_COLUMNS = `${PLAN_COLUMNS}, ${TARGET_COLUMNS}, plan_days(id, position, name, weekdays, updated_at, diet_meals(id, position, meal_type, label, updated_at, diet_meal_items(${ITEM_COLUMNS})), routine_exercises(${EXERCISE_COLUMNS}))`;

const dayRow = z.object({
  id: z.string(),
  position: z.number(),
  name: z.string().nullable(),
  weekdays: z.array(z.literal(WEEKDAYS)).nullable(),
  updated_at: z.string(),
  diet_meals: z.array(mealRow),
  routine_exercises: z.array(exerciseRow),
});

const structureRow = planRow.extend({
  kcal_target: z.number().nullable(),
  protein_target_g: z.number().nullable(),
  carbs_target_g: z.number().nullable(),
  fat_target_g: z.number().nullable(),
  plan_days: z.array(dayRow),
});

const positionRows = z.array(z.object({ position: z.number() }));

type EditableTable = 'plans' | 'plan_days' | 'diet_meals' | 'diet_meal_items' | 'routine_exercises';

/**
 * Una edición «condicionada» no tocó ninguna fila (T4.14, ADR 0041): o la fila ya no existe (`not_found`), o existe pero ya no es la
 * que se leyó (otro cambió su `updated_at`, o el plan se archivó entretanto): `conflict`. La RLS no da error al editar lo que no se
 * puede ni lo que no coincide, solo no toca nada, así que se mira si la fila sigue ahí. Dos consultas, sin atomicidad entre ellas: da
 * igual, porque con cualquiera de los dos errores la pantalla vuelve a leer el plan.
 */
async function whyNoRows(table: EditableTable, id: string): Promise<AppError> {
  const row = await execute(() =>
    getSupabase().from(table).select('id').eq('id', id).maybeSingle(),
  );
  return new AppError(row === null ? 'not_found' : 'conflict');
}

/** Los detalles de un ejercicio de rutina con los nombres de las columnas (los mismos al insertar y al editar). */
function toRoutineColumns(details: RoutineDetails) {
  return {
    sets: details.sets,
    reps_min: details.repsMin,
    reps_max: details.repsMax,
    rest_seconds: details.restSeconds,
    target_rpe: details.targetRpe,
    notes: details.notes,
  };
}

/**
 * La estructura de un plan de dieta (T4.8, ADR 0035; alimentos en T4.9, ADR 0036) o de rutina (T4.12, ADR 0039): el plan, sus días
 * y, de cada día, las comidas con sus alimentos (dieta) o los ejercicios (rutina), bajo RLS. Todo lanza `AppError` (nunca el
 * mensaje del servidor).
 *   - `read(planId)`: una sola consulta con todo embebido; `null` si el plan no existe o no es suyo (la RLS no distingue los
 *     casos). Los macros de cada alimento y el nombre de cada ejercicio son los que COPIÓ el trigger al guardarlos: la app no los
 *     calcula ni los escribe.
 *   - `addDay` / `addMeal` / `addItem`: añaden AL FINAL (posición = la mayor + 1, leída justo antes para no usar una caché vieja).
 *     El plan y el tipo de plan los comprueban la RLS y los triggers de la migración 005: una comida solo cuelga de un plan de
 *     dieta, y un alimento solo puede ser del catálogo o del dueño del plan.
 *   - `updateItemQuantity` / `removeItem`: cambian la cantidad (el trigger recalcula los macros) o quitan el alimento.
 *   - `addExercise` / `updateExercise` / `removeExercise` (T4.12, ADR 0039): lo mismo con los ejercicios de un día de rutina. Al
 *     añadir va al final del día. Editar cambia series, repeticiones, descanso, RPE y nota, no el ejercicio: para otro ejercicio
 *     se quita y se añade el nuevo. Un ejercicio solo cuelga de una rutina y debe ser del catálogo o del dueño del plan.
 *   - `reorderExercises` / `duplicateExercise` (T4.13, ADR 0040): RPC atómicas de la migración 018, como las de las comidas: reordenar
 *     manda la lista COMPLETA de ids del día en el orden nuevo (si ya no es la del día, `conflict`); duplicar copia el ejercicio con
 *     sus detalles justo después del original.
 *   - `updateTargets` (T4.10, ADR 0037): fija los objetivos diarios del plan (kcal y macros, cada uno opcional). Un plan archivado
 *     o ajeno no se toca: la RLS lo deja en cero filas y sale `not_found`.
 *   - `reorderDays` / `reorderMeals` / `duplicateDay` / `duplicateMeal` (T4.11, ADR 0038): RPC atómicas de la migración 017. Reordenar
 *     manda la lista COMPLETA de ids en el orden nuevo (si ya no es la del plan, `conflict`); duplicar copia con sus alimentos justo
 *     después del original. No son escrituras sueltas: un intercambio de posiciones por `update` chocaría con la restricción única.
 *   - `deleteDay` / `deleteMeal`: borran por id (lo de dentro cae en cascada). `updateDay` cambia el nombre y los días de la
 *     semana (ADR 0089); `updateMeal`, el nombre y el tipo de la comida.
 *   - Control de concurrencia (T4.14, ADR 0041): las cinco ediciones en su sitio (`updateExercise`, `updateItemQuantity`,
 *     `updateTargets`, `updateDay`, `updateMeal`) reciben la marca (`updated_at`) de la fila tal como se leyó y solo escriben si sigue
 *     siendo esa (`... where id = x and updated_at = marca`). Sin filas tocadas, `conflict` si la fila sigue existiendo (otro cambió
 *     antes, o el plan se archivó) y `not_found` si ya no existe.
 */
export const structureRepository = {
  async read(planId: string): Promise<PlanStructure | null> {
    const data = await execute(() =>
      getSupabase().from('plans').select(STRUCTURE_COLUMNS).eq('id', planId).maybeSingle(),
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
      targets: {
        kcal: row.data.kcal_target,
        proteinG: row.data.protein_target_g,
        carbsG: row.data.carbs_target_g,
        fatG: row.data.fat_target_g,
      },
      days: sortDays(
        row.data.plan_days.map((day) => ({
          id: day.id,
          position: day.position,
          name: day.name,
          weekdays: WEEKDAYS.filter((weekday) => day.weekdays?.includes(weekday) ?? false),
          updatedAt: day.updated_at,
          exercises: day.routine_exercises.map((exercise) => ({
            id: exercise.id,
            position: exercise.position,
            exerciseId: exercise.exercise_id,
            exerciseName: exercise.exercise_name,
            sets: exercise.sets,
            repsMin: exercise.reps_min,
            repsMax: exercise.reps_max,
            restSeconds: exercise.rest_seconds,
            targetRpe: exercise.target_rpe,
            notes: exercise.notes,
            updatedAt: exercise.updated_at,
          })),
          meals: day.diet_meals.map((meal) => ({
            id: meal.id,
            position: meal.position,
            mealType: meal.meal_type,
            label: meal.label,
            updatedAt: meal.updated_at,
            items: meal.diet_meal_items.map((item) => ({
              id: item.id,
              position: item.position,
              foodId: item.food_id,
              foodName: item.food_name,
              quantityG: item.quantity_g,
              kcal: item.kcal,
              proteinG: item.protein_g,
              carbsG: item.carbs_g,
              fatG: item.fat_g,
              fiberG: item.fiber_g,
              updatedAt: item.updated_at,
            })),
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

  async addItem(mealId: string, input: ItemInput): Promise<void> {
    const last = await execute(() =>
      getSupabase()
        .from('diet_meal_items')
        .select('position')
        .eq('meal_id', mealId)
        .order('position', { ascending: false })
        .limit(1),
    );
    const positions = positionRows.safeParse(last);
    if (!positions.success) {
      throw new AppError('unknown');
    }
    // Solo las columnas del GRANT de insert: el plan, el nombre y los macros los rellenan los triggers de la migración 005.
    const item = {
      meal_id: mealId,
      position: nextPosition(positions.data.map((row) => row.position)),
      food_id: input.foodId,
      quantity_g: input.quantityG,
    };
    await execute(() =>
      getSupabase()
        .from('diet_meal_items')
        // @ts-expect-error El tipo generado exige plan_id, food_name y los macros, pero los rellenan los triggers fill_diet_item_plan y snapshot_diet_item (no están en el GRANT de insert).
        .insert(item),
    );
  },

  async addExercise(dayId: string, input: RoutineExerciseInput): Promise<void> {
    const last = await execute(() =>
      getSupabase()
        .from('routine_exercises')
        .select('position')
        .eq('plan_day_id', dayId)
        .order('position', { ascending: false })
        .limit(1),
    );
    const positions = positionRows.safeParse(last);
    if (!positions.success) {
      throw new AppError('unknown');
    }
    // Solo las columnas del GRANT de insert: el plan y el nombre los rellenan los triggers de la migración 005, y el trigger
    // comprueba que el ejercicio sea del catálogo o del dueño del plan, y que el plan sea una rutina.
    const exercise = {
      plan_day_id: dayId,
      position: nextPosition(positions.data.map((row) => row.position)),
      exercise_id: input.exerciseId,
      ...toRoutineColumns(input),
    };
    await execute(() =>
      getSupabase()
        .from('routine_exercises')
        // @ts-expect-error El tipo generado exige plan_id y exercise_name, pero los rellenan los triggers fill_routine_exercise_plan y snapshot_routine_exercise (no están en el GRANT de insert).
        .insert(exercise),
    );
  },

  async updateExercise(
    exerciseRowId: string,
    details: RoutineDetails,
    updatedAt: string,
  ): Promise<void> {
    const rows = await execute(() =>
      getSupabase()
        .from('routine_exercises')
        .update(toRoutineColumns(details))
        .eq('id', exerciseRowId)
        .eq('updated_at', updatedAt)
        .select('id'),
    );
    if (!Array.isArray(rows) || rows.length === 0) {
      throw await whyNoRows('routine_exercises', exerciseRowId);
    }
  },

  async removeExercise(exerciseRowId: string): Promise<void> {
    await execute(() => getSupabase().from('routine_exercises').delete().eq('id', exerciseRowId));
  },

  async updateItemQuantity(itemId: string, quantityG: number, updatedAt: string): Promise<void> {
    const rows = await execute(() =>
      getSupabase()
        .from('diet_meal_items')
        .update({ quantity_g: quantityG })
        .eq('id', itemId)
        .eq('updated_at', updatedAt)
        .select('id'),
    );
    if (!Array.isArray(rows) || rows.length === 0) {
      throw await whyNoRows('diet_meal_items', itemId);
    }
  },

  async removeItem(itemId: string): Promise<void> {
    await execute(() => getSupabase().from('diet_meal_items').delete().eq('id', itemId));
  },

  async updateTargets(planId: string, targets: DietTargets, updatedAt: string): Promise<void> {
    // Las cuatro columnas a la vez: un campo vacío es `null` (sin objetivo), no «no tocar». El estado y la versión del plan no
    // cambian (un plan activo admite cambiar el objetivo; publicar de nuevo es cosa de T4.17).
    const rows = await execute(() =>
      getSupabase()
        .from('plans')
        .update({
          kcal_target: targets.kcal,
          protein_target_g: targets.proteinG,
          carbs_target_g: targets.carbsG,
          fat_target_g: targets.fatG,
        })
        .eq('id', planId)
        .eq('updated_at', updatedAt)
        .select('id'),
    );
    if (!Array.isArray(rows) || rows.length === 0) {
      throw await whyNoRows('plans', planId);
    }
  },

  async reorderDays(planId: string, dayIds: readonly string[]): Promise<void> {
    await execute(() =>
      getSupabase().rpc('reorder_plan_days', { p_plan_id: planId, p_day_ids: [...dayIds] }),
    );
  },

  async reorderMeals(dayId: string, mealIds: readonly string[]): Promise<void> {
    await execute(() =>
      getSupabase().rpc('reorder_diet_meals', { p_day_id: dayId, p_meal_ids: [...mealIds] }),
    );
  },

  async reorderExercises(dayId: string, exerciseIds: readonly string[]): Promise<void> {
    await execute(() =>
      getSupabase().rpc('reorder_routine_exercises', {
        p_day_id: dayId,
        p_exercise_ids: [...exerciseIds],
      }),
    );
  },

  async duplicateExercise(exerciseRowId: string): Promise<void> {
    await execute(() =>
      getSupabase().rpc('duplicate_routine_exercise', { p_exercise_id: exerciseRowId }),
    );
  },

  async duplicateDay(dayId: string): Promise<void> {
    await execute(() => getSupabase().rpc('duplicate_plan_day', { p_day_id: dayId }));
  },

  async duplicateMeal(mealId: string): Promise<void> {
    await execute(() => getSupabase().rpc('duplicate_diet_meal', { p_meal_id: mealId }));
  },

  async deleteDay(dayId: string): Promise<void> {
    await execute(() => getSupabase().from('plan_days').delete().eq('id', dayId));
  },

  async deleteMeal(mealId: string): Promise<void> {
    await execute(() => getSupabase().from('diet_meals').delete().eq('id', mealId));
  },

  async updateDay(dayId: string, input: DayEdit, updatedAt: string): Promise<void> {
    const rows = await execute(() =>
      getSupabase()
        .from('plan_days')
        // Sin días elegidos es `null`: la base no admite una lista vacía.
        .update({
          name: input.name,
          weekdays: input.weekdays.length === 0 ? null : [...input.weekdays],
        })
        .eq('id', dayId)
        .eq('updated_at', updatedAt)
        .select('id'),
    );
    if (!Array.isArray(rows) || rows.length === 0) {
      throw await whyNoRows('plan_days', dayId);
    }
  },

  async updateMeal(mealId: string, input: MealInput, updatedAt: string): Promise<void> {
    const rows = await execute(() =>
      getSupabase()
        .from('diet_meals')
        .update({ meal_type: input.mealType, label: input.label })
        .eq('id', mealId)
        .eq('updated_at', updatedAt)
        .select('id'),
    );
    if (!Array.isArray(rows) || rows.length === 0) {
      throw await whyNoRows('diet_meals', mealId);
    }
  },
};
