import { AppError } from '@/core/errors';
import { getSupabase } from '@/core/supabase';

import { structureRepository } from '../structure-repository';

jest.mock('@/core/supabase', () => ({ getSupabase: jest.fn() }));

const mockGetSupabase = jest.mocked(getSupabase);

type Reply = { data: unknown; error: { code?: string; message?: string } | null };

/** Las respuestas, en el orden en que se hacen las consultas de una operación. */
let replies: Reply[];
let from: jest.Mock;
let select: jest.Mock;
let eq: jest.Mock;
let order: jest.Mock;
let limit: jest.Mock;
let insert: jest.Mock;
let update: jest.Mock;
let updateEq: jest.Mock;
let updateSelect: jest.Mock;
let remove: jest.Mock;
let removeEq: jest.Mock;
let maybeSingle: jest.Mock;
let rpc: jest.Mock;

/** Marcas con microsegundos, tal como las devuelve Postgres: nunca se convierten en fecha (se perderían). */
const STAMP = '2026-12-04T10:00:00.123456+00:00';
const DAY_STAMP = '2026-12-04T10:00:01.234567+00:00';
const MEAL_STAMP = '2026-12-04T10:00:02.345678+00:00';

const next = () => Promise.resolve(replies.shift() ?? { data: null, error: null });

const ITEM_ROW = {
  id: 'i1',
  position: 0,
  food_id: 'f1',
  food_name: 'Pollo',
  quantity_g: 150,
  kcal: 247.5,
  protein_g: 46.5,
  carbs_g: 0,
  fat_g: 5.4,
  fiber_g: null,
  updated_at: STAMP,
};

const EXERCISE_ROW = {
  id: 'e1',
  position: 0,
  exercise_id: 'x1',
  exercise_name: 'Press banca',
  sets: 4,
  reps_min: 8,
  reps_max: 12,
  rest_seconds: 90,
  target_rpe: 7.5,
  notes: 'Controla la bajada',
  updated_at: STAMP,
};

const PLAN_ROW = {
  id: 'plan-1',
  kind: 'diet',
  name: 'Definición',
  status: 'draft',
  client_id: 'cli-1',
  updated_at: '2026-12-04T10:00:00Z',
  kcal_target: null,
  protein_target_g: null,
  carbs_target_g: null,
  fat_target_g: null,
};

beforeEach(() => {
  replies = [];
  maybeSingle = jest.fn(next);
  limit = jest.fn(next);
  order = jest.fn(() => ({ limit }));
  eq = jest.fn(() => ({ maybeSingle, order }));
  select = jest.fn(() => ({ eq }));
  insert = jest.fn(next);
  updateSelect = jest.fn(next);
  updateEq = jest.fn(() => ({ eq: updateEq, select: updateSelect }));
  update = jest.fn(() => ({ eq: updateEq }));
  removeEq = jest.fn(next);
  remove = jest.fn(() => ({ eq: removeEq }));
  from = jest.fn(() => ({ select, insert, update, delete: remove }));
  rpc = jest.fn(next);
  mockGetSupabase
    .mockReset()
    .mockReturnValue({ from, rpc } as unknown as ReturnType<typeof getSupabase>);
});

describe('structureRepository.read', () => {
  it('lee el plan con sus días, comidas y alimentos en UNA consulta y los devuelve por orden', async () => {
    replies = [
      {
        data: {
          ...PLAN_ROW,
          plan_days: [
            {
              id: 'd2',
              position: 1,
              name: null,
              weekdays: null,
              updated_at: DAY_STAMP,
              diet_meals: [],
              routine_exercises: [],
            },
            {
              id: 'd1',
              position: 0,
              name: 'Lunes',
              weekdays: null,
              updated_at: DAY_STAMP,
              routine_exercises: [],
              diet_meals: [
                {
                  id: 'm2',
                  position: 1,
                  meal_type: 'dinner',
                  label: null,
                  updated_at: MEAL_STAMP,
                  diet_meal_items: [],
                },
                {
                  id: 'm1',
                  position: 0,
                  meal_type: 'breakfast',
                  label: 'Pronto',
                  updated_at: MEAL_STAMP,
                  diet_meal_items: [
                    { ...ITEM_ROW, id: 'i2', position: 3, food_id: null, fiber_g: 1.25 },
                    ITEM_ROW,
                  ],
                },
              ],
            },
          ],
        },
        error: null,
      },
    ];

    const structure = await structureRepository.read('plan-1');

    expect(from).toHaveBeenCalledTimes(1);
    expect(from).toHaveBeenCalledWith('plans');
    const columns = String(select.mock.calls[0]?.[0]);
    expect(columns).toContain('plan_days(id, position, name, weekdays, updated_at, diet_meals(');
    expect(columns).toContain('label, updated_at, diet_meal_items(');
    // Cada alimento pide también su marca (T4.14): sin ella la edición no tendría con qué condicionarse.
    expect(columns).toContain(
      'diet_meal_items(id, position, food_id, food_name, quantity_g, kcal, protein_g, carbs_g, fat_g, fiber_g, updated_at)',
    );
    expect(eq).toHaveBeenCalledWith('id', 'plan-1');
    expect(structure?.plan).toMatchObject({ id: 'plan-1', kind: 'diet', status: 'draft' });
    expect(structure?.days.map((d) => d.id)).toEqual(['d1', 'd2']);
    expect(structure?.days[0]?.meals.map((m) => m.id)).toEqual(['m1', 'm2']);
    expect(structure?.days[0]?.meals[0]).toMatchObject({
      mealType: 'breakfast',
      label: 'Pronto',
    });
    // Cada nivel trae SU marca (T4.14), tal cual la devolvió la base (con microsegundos).
    expect(structure?.days.map((d) => d.updatedAt)).toEqual([DAY_STAMP, DAY_STAMP]);
    expect(structure?.days[0]?.meals.map((m) => m.updatedAt)).toEqual([MEAL_STAMP, MEAL_STAMP]);
    // Los macros son los que copió la base de datos (con la fibra `null` = sin dato), por orden de posición.
    expect(structure?.days[0]?.meals[0]?.items).toEqual([
      {
        id: 'i1',
        position: 0,
        foodId: 'f1',
        foodName: 'Pollo',
        quantityG: 150,
        kcal: 247.5,
        proteinG: 46.5,
        carbsG: 0,
        fatG: 5.4,
        fiberG: null,
        updatedAt: STAMP,
      },
      {
        id: 'i2',
        position: 3,
        foodId: null,
        foodName: 'Pollo',
        quantityG: 150,
        kcal: 247.5,
        proteinG: 46.5,
        carbsG: 0,
        fatG: 5.4,
        fiberG: 1.25,
        updatedAt: STAMP,
      },
    ]);
  });

  it('pide y devuelve los objetivos diarios del plan (T4.10): los fijados con su valor y el resto, null', async () => {
    replies = [
      {
        data: {
          ...PLAN_ROW,
          kcal_target: 2000.5,
          protein_target_g: 150,
          fat_target_g: 60.5,
          plan_days: [],
        },
        error: null,
      },
    ];

    const structure = await structureRepository.read('plan-1');

    const columns = String(select.mock.calls[0]?.[0]);
    expect(columns).toContain('kcal_target, protein_target_g, carbs_target_g, fat_target_g');
    expect(structure?.targets).toEqual({ kcal: 2000.5, proteinG: 150, carbsG: null, fatG: 60.5 });
  });

  it('un plan sin objetivos devuelve los cuatro a null', async () => {
    replies = [{ data: { ...PLAN_ROW, plan_days: [] }, error: null }];

    const structure = await structureRepository.read('plan-1');

    expect(structure?.targets).toEqual({ kcal: null, proteinG: null, carbsG: null, fatG: null });
  });

  it('un objetivo que no es un número (o falta la columna) es un error, no datos a medias', async () => {
    replies = [{ data: { ...PLAN_ROW, kcal_target: '2000', plan_days: [] }, error: null }];

    await expect(structureRepository.read('plan-1')).rejects.toBeInstanceOf(AppError);
  });

  it('una fila sin su marca `updated_at` (día, comida, alimento o ejercicio) es un error, no datos a medias', async () => {
    const meal = {
      id: 'm1',
      position: 0,
      meal_type: 'lunch',
      label: null,
      updated_at: MEAL_STAMP,
      diet_meal_items: [ITEM_ROW],
    };
    const day = {
      id: 'd1',
      position: 0,
      name: null,
      weekdays: null,
      updated_at: DAY_STAMP,
      diet_meals: [meal],
      routine_exercises: [EXERCISE_ROW],
    };
    const variants = [
      day, // control: con todas las marcas se lee bien
      { ...day, updated_at: undefined },
      { ...day, diet_meals: [{ ...meal, updated_at: undefined }] },
      {
        ...day,
        diet_meals: [{ ...meal, diet_meal_items: [{ ...ITEM_ROW, updated_at: undefined }] }],
      },
      { ...day, routine_exercises: [{ ...EXERCISE_ROW, updated_at: undefined }] },
    ];

    replies = [{ data: { ...PLAN_ROW, plan_days: [variants[0]] }, error: null }];
    await expect(structureRepository.read('plan-1')).resolves.not.toBeNull();
    for (const variant of variants.slice(1)) {
      replies = [{ data: { ...PLAN_ROW, plan_days: [variant] }, error: null }];
      await expect(structureRepository.read('plan-1')).rejects.toBeInstanceOf(AppError);
    }
  });

  it('los días de la semana llegan de lunes a domingo (null = ninguno) y uno que no existe es un error', async () => {
    const day = {
      id: 'd1',
      position: 0,
      name: null,
      updated_at: DAY_STAMP,
      diet_meals: [],
      routine_exercises: [],
    };
    replies = [
      {
        data: {
          ...PLAN_ROW,
          plan_days: [
            { ...day, weekdays: [7, 1, 3] },
            { ...day, id: 'd2', position: 1, weekdays: null },
          ],
        },
        error: null,
      },
    ];
    const structure = await structureRepository.read('plan-1');
    expect(structure?.days.map((d) => d.weekdays)).toEqual([[1, 3, 7], []]);

    replies = [{ data: { ...PLAN_ROW, plan_days: [{ ...day, weekdays: [8] }] }, error: null }];
    await expect(structureRepository.read('plan-1')).rejects.toBeInstanceOf(AppError);
  });

  it('un plan que no existe o no es suyo es null (la RLS no distingue los casos)', async () => {
    replies = [{ data: null, error: null }];

    await expect(structureRepository.read('ajeno')).resolves.toBeNull();
  });

  it('una respuesta con otra forma es un error, no datos a medias', async () => {
    replies = [{ data: { ...PLAN_ROW, plan_days: [{ id: 'd1' }] }, error: null }];

    await expect(structureRepository.read('plan-1')).rejects.toBeInstanceOf(AppError);
  });

  it('traduce el fallo del servidor a AppError, sin su mensaje', async () => {
    replies = [{ data: null, error: { code: '22P02', message: 'invalid uuid de Ana' } }];

    const failure = await structureRepository.read('nada').catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(AppError);
    expect(JSON.stringify(failure)).not.toContain('Ana');
  });
});

describe('structureRepository.addDay', () => {
  it('añade al final: lee la mayor posición del plan e inserta la siguiente', async () => {
    replies = [
      { data: [{ position: 4 }], error: null },
      { data: null, error: null },
    ];

    await structureRepository.addDay('plan-1', { name: 'Lunes' });

    expect(from).toHaveBeenNthCalledWith(1, 'plan_days');
    expect(eq).toHaveBeenCalledWith('plan_id', 'plan-1');
    expect(order).toHaveBeenCalledWith('position', { ascending: false });
    expect(limit).toHaveBeenCalledWith(1);
    expect(from).toHaveBeenNthCalledWith(2, 'plan_days');
    expect(insert).toHaveBeenCalledWith({ plan_id: 'plan-1', position: 5, name: 'Lunes' });
  });

  it('el primer día es la posición 0 y puede no tener nombre', async () => {
    replies = [
      { data: [], error: null },
      { data: null, error: null },
    ];

    await structureRepository.addDay('plan-1', { name: null });

    expect(insert).toHaveBeenCalledWith({ plan_id: 'plan-1', position: 0, name: null });
  });

  it('si la lectura de la posición falla, no inserta nada', async () => {
    replies = [{ data: null, error: { code: '42501' } }];

    await expect(structureRepository.addDay('plan-1', { name: null })).rejects.toBeInstanceOf(
      AppError,
    );
    expect(insert).not.toHaveBeenCalled();
  });

  it('si el servidor rechaza el alta (plan archivado, RLS) lanza AppError', async () => {
    replies = [
      { data: [], error: null },
      { data: null, error: { code: '42501' } },
    ];

    await expect(structureRepository.addDay('plan-1', { name: null })).rejects.toBeInstanceOf(
      AppError,
    );
  });
});

describe('structureRepository.addMeal', () => {
  it('añade al final del día con su tipo y nombre, sin mandar plan_id (lo pone el trigger)', async () => {
    replies = [
      { data: [{ position: 1 }], error: null },
      { data: null, error: null },
    ];

    await structureRepository.addMeal('day-1', { mealType: 'snack', label: 'Pre-entreno' });

    expect(from).toHaveBeenNthCalledWith(1, 'diet_meals');
    expect(eq).toHaveBeenCalledWith('plan_day_id', 'day-1');
    expect(insert).toHaveBeenCalledWith({
      plan_day_id: 'day-1',
      position: 2,
      meal_type: 'snack',
      label: 'Pre-entreno',
    });
    expect(insert.mock.calls[0]?.[0]).not.toHaveProperty('plan_id');
  });

  it('la primera comida de un día es la posición 0', async () => {
    replies = [
      { data: [], error: null },
      { data: null, error: null },
    ];

    await structureRepository.addMeal('day-1', { mealType: 'lunch', label: null });

    expect(insert).toHaveBeenCalledWith(expect.objectContaining({ position: 0, label: null }));
  });

  it('una comida en un plan de rutina o ajeno lo rechaza la base y sale como AppError', async () => {
    replies = [
      { data: [], error: null },
      { data: null, error: { code: '23514' } },
    ];

    await expect(
      structureRepository.addMeal('day-1', { mealType: 'lunch', label: null }),
    ).rejects.toBeInstanceOf(AppError);
  });
});

describe('structureRepository.addItem', () => {
  it('añade al final de la comida y manda SOLO las columnas del GRANT (ni plan, ni nombre, ni macros)', async () => {
    replies = [
      { data: [{ position: 2 }], error: null },
      { data: null, error: null },
    ];

    await structureRepository.addItem('meal-1', { foodId: 'f1', quantityG: 72.5 });

    expect(from).toHaveBeenNthCalledWith(1, 'diet_meal_items');
    expect(eq).toHaveBeenCalledWith('meal_id', 'meal-1');
    expect(order).toHaveBeenCalledWith('position', { ascending: false });
    expect(from).toHaveBeenNthCalledWith(2, 'diet_meal_items');
    // Un objeto EXACTO: los macros los calcula el trigger `snapshot_diet_item`, la app no los escribe.
    expect(insert).toHaveBeenCalledWith({
      meal_id: 'meal-1',
      position: 3,
      food_id: 'f1',
      quantity_g: 72.5,
    });
  });

  it('el primer alimento de una comida es la posición 0', async () => {
    replies = [
      { data: [], error: null },
      { data: null, error: null },
    ];

    await structureRepository.addItem('meal-1', { foodId: 'f1', quantityG: 100 });

    expect(insert).toHaveBeenCalledWith(expect.objectContaining({ position: 0 }));
  });

  it('si la lectura de la posición falla, no inserta nada', async () => {
    replies = [{ data: null, error: { code: '42501' } }];

    await expect(
      structureRepository.addItem('meal-1', { foodId: 'f1', quantityG: 100 }),
    ).rejects.toBeInstanceOf(AppError);
    expect(insert).not.toHaveBeenCalled();
  });

  it('un alimento ajeno o un plan archivado lo rechaza la base y sale como AppError, sin su mensaje', async () => {
    replies = [
      { data: [], error: null },
      { data: null, error: { code: '42501', message: 'food not available: Pollo de Ana' } },
    ];

    const failure = await structureRepository
      .addItem('meal-1', { foodId: 'ajeno', quantityG: 100 })
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(AppError);
    expect(JSON.stringify(failure)).not.toContain('Ana');
  });
});

describe('structureRepository.updateItemQuantity', () => {
  it('cambia SOLO la cantidad del alimento (el trigger recalcula los macros), con la marca leída', async () => {
    replies = [{ data: [{ id: 'i1' }], error: null }];

    await structureRepository.updateItemQuantity('i1', 250, STAMP);

    expect(from).toHaveBeenCalledWith('diet_meal_items');
    expect(update).toHaveBeenCalledWith({ quantity_g: 250 });
    expect(updateEq).toHaveBeenCalledWith('id', 'i1');
    expect(updateEq).toHaveBeenCalledWith('updated_at', STAMP);
    expect(updateSelect).toHaveBeenCalledWith('id');
  });

  it('un alimento sin catálogo (23514) o cualquier fallo sale como AppError', async () => {
    replies = [{ data: null, error: { code: '23514' } }];

    await expect(structureRepository.updateItemQuantity('i1', 250, STAMP)).rejects.toBeInstanceOf(
      AppError,
    );
  });
});

describe('structureRepository.removeItem', () => {
  it('borra el alimento por su id', async () => {
    replies = [{ data: null, error: null }];

    await structureRepository.removeItem('i1');

    expect(from).toHaveBeenCalledWith('diet_meal_items');
    expect(removeEq).toHaveBeenCalledWith('id', 'i1');
  });

  it('un fallo del servidor sale como AppError', async () => {
    replies = [{ data: null, error: { code: '42501' } }];

    await expect(structureRepository.removeItem('i1')).rejects.toBeInstanceOf(AppError);
  });
});

describe('structureRepository.updateTargets', () => {
  it('escribe las CUATRO columnas del plan dado, con null donde no hay objetivo, y con la marca leída', async () => {
    replies = [{ data: [{ id: 'plan-1' }], error: null }];

    await structureRepository.updateTargets(
      'plan-1',
      { kcal: 2000, proteinG: null, carbsG: 250.5, fatG: null },
      STAMP,
    );

    expect(from).toHaveBeenCalledWith('plans');
    expect(update).toHaveBeenCalledWith({
      kcal_target: 2000,
      protein_target_g: null,
      carbs_target_g: 250.5,
      fat_target_g: null,
    });
    expect(updateEq).toHaveBeenCalledWith('id', 'plan-1');
    expect(updateEq).toHaveBeenCalledWith('updated_at', STAMP);
    expect(updateSelect).toHaveBeenCalledWith('id');
  });

  it('un cero es un objetivo y se guarda como 0: solo null quita el objetivo', async () => {
    replies = [{ data: [{ id: 'plan-1' }], error: null }];

    await structureRepository.updateTargets(
      'plan-1',
      { kcal: 0, proteinG: 0, carbsG: 0, fatG: 0 },
      STAMP,
    );

    expect(update).toHaveBeenCalledWith({
      kcal_target: 0,
      protein_target_g: 0,
      carbs_target_g: 0,
      fat_target_g: 0,
    });
  });

  it('un rechazo del servidor (restricción de rango, plan archivado) sale como AppError, sin su mensaje', async () => {
    replies = [{ data: null, error: { code: '23514', message: 'plan de Ana' } }];

    const failure = await structureRepository
      .updateTargets('plan-1', { kcal: 99999, proteinG: null, carbsG: null, fatG: null }, STAMP)
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(AppError);
    expect(JSON.stringify(failure)).not.toContain('Ana');
  });
});

describe('structureRepository.reorderDays / reorderMeals (T4.11)', () => {
  it('reordenar días manda la lista COMPLETA de ids en el orden pedido a la RPC atómica', async () => {
    replies = [{ data: null, error: null }];

    await structureRepository.reorderDays('plan-1', ['d2', 'd1', 'd3']);

    expect(rpc).toHaveBeenCalledWith('reorder_plan_days', {
      p_plan_id: 'plan-1',
      p_day_ids: ['d2', 'd1', 'd3'],
    });
    // Ninguna escritura suelta: un intercambio por `update` chocaría con la restricción única de la posición.
    expect(from).not.toHaveBeenCalled();
  });

  it('reordenar comidas manda el día y la lista completa de sus comidas', async () => {
    replies = [{ data: null, error: null }];

    await structureRepository.reorderMeals('day-1', ['m2', 'm1']);

    expect(rpc).toHaveBeenCalledWith('reorder_diet_meals', {
      p_day_id: 'day-1',
      p_meal_ids: ['m2', 'm1'],
    });
    expect(from).not.toHaveBeenCalled();
  });

  it('una lista que ya no es la del plan (se añadió o borró algo en otro dispositivo) sale como conflict', async () => {
    replies = [{ data: null, error: { code: 'P0001', message: 'conflict' } }];

    const failure = await structureRepository
      .reorderDays('plan-1', ['d1'])
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(AppError);
    expect(failure).toMatchObject({ code: 'conflict' });
  });

  it('un plan archivado sale como plan_archived y uno ajeno, como forbidden', async () => {
    replies = [
      { data: null, error: { code: 'P0001', message: 'plan_archived' } },
      { data: null, error: { code: '42501', message: 'forbidden' } },
    ];

    await expect(structureRepository.reorderMeals('day-1', ['m1'])).rejects.toMatchObject({
      code: 'plan_archived',
    });
    await expect(structureRepository.reorderDays('plan-1', ['d1'])).rejects.toMatchObject({
      code: 'forbidden',
    });
  });

  it('un fallo de red sale como AppError', async () => {
    rpc.mockRejectedValueOnce(new TypeError('Network request failed'));

    await expect(structureRepository.reorderDays('plan-1', ['d1'])).rejects.toBeInstanceOf(
      AppError,
    );
  });
});

describe('structureRepository.duplicateDay / duplicateMeal (T4.11)', () => {
  it('duplicar un día llama a la RPC con su id (la copia, en el servidor, es atómica)', async () => {
    replies = [{ data: 'new-day', error: null }];

    await structureRepository.duplicateDay('day-1');

    expect(rpc).toHaveBeenCalledWith('duplicate_plan_day', { p_day_id: 'day-1' });
    expect(from).not.toHaveBeenCalled();
  });

  it('duplicar una comida llama a la RPC con su id', async () => {
    replies = [{ data: 'new-meal', error: null }];

    await structureRepository.duplicateMeal('meal-1');

    expect(rpc).toHaveBeenCalledWith('duplicate_diet_meal', { p_meal_id: 'meal-1' });
    expect(from).not.toHaveBeenCalled();
  });

  it('los rechazos de la base (archivado, sin vínculo, borrado entre medias) salen como su código', async () => {
    replies = [
      { data: null, error: { code: 'P0001', message: 'plan_archived' } },
      { data: null, error: { code: '42501', message: 'not_linked' } },
      { data: null, error: { code: 'P0002', message: 'not_found' } },
    ];

    await expect(structureRepository.duplicateDay('d')).rejects.toMatchObject({
      code: 'plan_archived',
    });
    await expect(structureRepository.duplicateMeal('m')).rejects.toMatchObject({
      code: 'not_linked',
    });
    await expect(structureRepository.duplicateMeal('m')).rejects.toMatchObject({
      code: 'not_found',
    });
  });
});

describe('structureRepository.reorderExercises / duplicateExercise (T4.13)', () => {
  it('reordenar manda el día y la lista COMPLETA de sus ejercicios a la RPC atómica, sin escrituras sueltas', async () => {
    replies = [{ data: null, error: null }];

    await structureRepository.reorderExercises('day-1', ['x2', 'x1', 'x3']);

    expect(rpc).toHaveBeenCalledWith('reorder_routine_exercises', {
      p_day_id: 'day-1',
      p_exercise_ids: ['x2', 'x1', 'x3'],
    });
    expect(from).not.toHaveBeenCalled();
  });

  it('duplicar llama a la RPC con el id del ejercicio (la copia, en el servidor, es atómica)', async () => {
    replies = [{ data: 'new-exercise', error: null }];

    await structureRepository.duplicateExercise('x1');

    expect(rpc).toHaveBeenCalledWith('duplicate_routine_exercise', { p_exercise_id: 'x1' });
    expect(from).not.toHaveBeenCalled();
  });

  it('los rechazos de la base salen como su código (conflicto, archivado, sin vínculo, borrado entre medias, ajeno)', async () => {
    replies = [
      { data: null, error: { code: 'P0001', message: 'conflict' } },
      { data: null, error: { code: 'P0001', message: 'plan_archived' } },
      { data: null, error: { code: '42501', message: 'not_linked' } },
      { data: null, error: { code: 'P0002', message: 'not_found' } },
      { data: null, error: { code: '42501', message: 'forbidden' } },
    ];

    await expect(structureRepository.reorderExercises('d', ['x'])).rejects.toMatchObject({
      code: 'conflict',
    });
    await expect(structureRepository.duplicateExercise('x')).rejects.toMatchObject({
      code: 'plan_archived',
    });
    await expect(structureRepository.duplicateExercise('x')).rejects.toMatchObject({
      code: 'not_linked',
    });
    await expect(structureRepository.duplicateExercise('x')).rejects.toMatchObject({
      code: 'not_found',
    });
    await expect(structureRepository.reorderExercises('d', ['x'])).rejects.toMatchObject({
      code: 'forbidden',
    });
  });

  it('un fallo de red sale como AppError', async () => {
    rpc.mockRejectedValueOnce(new TypeError('Network request failed'));

    await expect(structureRepository.duplicateExercise('x')).rejects.toBeInstanceOf(AppError);
  });
});

describe('structureRepository.deleteDay / deleteMeal (T4.11)', () => {
  it('borrar un día lo borra por su id (sus comidas y alimentos caen en cascada)', async () => {
    replies = [{ data: null, error: null }];

    await structureRepository.deleteDay('day-1');

    expect(from).toHaveBeenCalledWith('plan_days');
    expect(removeEq).toHaveBeenCalledWith('id', 'day-1');
  });

  it('borrar una comida la borra por su id (sus alimentos caen en cascada)', async () => {
    replies = [{ data: null, error: null }];

    await structureRepository.deleteMeal('meal-1');

    expect(from).toHaveBeenCalledWith('diet_meals');
    expect(removeEq).toHaveBeenCalledWith('id', 'meal-1');
  });

  it('un fallo del servidor sale como AppError', async () => {
    replies = [
      { data: null, error: { code: '42501' } },
      { data: null, error: { code: '42501' } },
    ];

    await expect(structureRepository.deleteDay('d')).rejects.toBeInstanceOf(AppError);
    await expect(structureRepository.deleteMeal('m')).rejects.toBeInstanceOf(AppError);
  });
});

describe('structureRepository.updateDay / updateMeal (T4.11)', () => {
  it('editar un día cambia SOLO su nombre (null = sin nombre) y sus días de la semana (ninguno = null), con la marca leída', async () => {
    replies = [
      { data: [{ id: 'd1' }], error: null },
      { data: [{ id: 'd1' }], error: null },
    ];

    await structureRepository.updateDay('d1', { name: 'Lunes', weekdays: [1, 4] }, STAMP);
    await structureRepository.updateDay('d1', { name: null, weekdays: [] }, DAY_STAMP);

    expect(from).toHaveBeenNthCalledWith(1, 'plan_days');
    expect(update).toHaveBeenNthCalledWith(1, { name: 'Lunes', weekdays: [1, 4] });
    expect(update).toHaveBeenNthCalledWith(2, { name: null, weekdays: null });
    expect(updateEq).toHaveBeenCalledWith('id', 'd1');
    expect(updateEq).toHaveBeenCalledWith('updated_at', STAMP);
    expect(updateEq).toHaveBeenCalledWith('updated_at', DAY_STAMP);
    expect(updateSelect).toHaveBeenCalledWith('id');
  });

  it('editar una comida cambia SOLO su tipo y su nombre, con la marca leída', async () => {
    replies = [{ data: [{ id: 'm1' }], error: null }];

    await structureRepository.updateMeal('m1', { mealType: 'dinner', label: 'Ligera' }, MEAL_STAMP);

    expect(from).toHaveBeenCalledWith('diet_meals');
    expect(update).toHaveBeenCalledWith({ meal_type: 'dinner', label: 'Ligera' });
    expect(updateEq).toHaveBeenCalledWith('id', 'm1');
    expect(updateEq).toHaveBeenCalledWith('updated_at', MEAL_STAMP);
  });

  it('un rechazo del servidor sale como AppError, sin su mensaje', async () => {
    replies = [{ data: null, error: { code: '23514', message: 'nombre de Ana' } }];

    const failure = await structureRepository
      .updateDay('d1', { name: 'x', weekdays: [] }, STAMP)
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(AppError);
    expect(JSON.stringify(failure)).not.toContain('Ana');
  });
});

describe('structureRepository.read: rutinas (T4.12)', () => {
  it('pide los ejercicios de cada día en la MISMA consulta, con las columnas de la rutina', async () => {
    replies = [{ data: { ...PLAN_ROW, kind: 'routine', plan_days: [] }, error: null }];

    await structureRepository.read('plan-1');

    expect(from).toHaveBeenCalledTimes(1);
    const columns = String(select.mock.calls[0]?.[0]);
    expect(columns).toContain(
      'routine_exercises(id, position, exercise_id, exercise_name, sets, reps_min, reps_max, rest_seconds, target_rpe, notes, updated_at)',
    );
  });

  it('devuelve los ejercicios de cada día por orden de posición, con sus detalles', async () => {
    replies = [
      {
        data: {
          ...PLAN_ROW,
          kind: 'routine',
          plan_days: [
            {
              id: 'd1',
              position: 0,
              name: 'Pecho',
              weekdays: null,
              updated_at: DAY_STAMP,
              diet_meals: [],
              routine_exercises: [
                { ...EXERCISE_ROW, id: 'e2', position: 2, exercise_id: null, rest_seconds: null },
                EXERCISE_ROW,
              ],
            },
          ],
        },
        error: null,
      },
    ];

    const structure = await structureRepository.read('plan-1');

    expect(structure?.plan.kind).toBe('routine');
    expect(structure?.days[0]?.meals).toEqual([]);
    expect(structure?.days[0]?.exercises).toEqual([
      {
        id: 'e1',
        position: 0,
        exerciseId: 'x1',
        exerciseName: 'Press banca',
        sets: 4,
        repsMin: 8,
        repsMax: 12,
        restSeconds: 90,
        targetRpe: 7.5,
        notes: 'Controla la bajada',
        updatedAt: STAMP,
      },
      {
        id: 'e2',
        position: 2,
        // El ejercicio se borró del catálogo: queda su nombre, `exerciseId` es null y el descanso, si no se indicó, también.
        exerciseId: null,
        exerciseName: 'Press banca',
        sets: 4,
        repsMin: 8,
        repsMax: 12,
        restSeconds: null,
        targetRpe: 7.5,
        notes: 'Controla la bajada',
        updatedAt: STAMP,
      },
    ]);
  });

  it('un día sin RPE ni nota los devuelve a null (sin dato, no cero)', async () => {
    replies = [
      {
        data: {
          ...PLAN_ROW,
          kind: 'routine',
          plan_days: [
            {
              id: 'd1',
              position: 0,
              name: null,
              weekdays: null,
              updated_at: DAY_STAMP,
              diet_meals: [],
              routine_exercises: [{ ...EXERCISE_ROW, target_rpe: null, notes: null }],
            },
          ],
        },
        error: null,
      },
    ];

    const structure = await structureRepository.read('plan-1');

    expect(structure?.days[0]?.exercises[0]).toMatchObject({ targetRpe: null, notes: null });
  });

  it('un ejercicio con otra forma (o un día sin la lista de ejercicios) es un error, no datos a medias', async () => {
    replies = [
      {
        data: {
          ...PLAN_ROW,
          plan_days: [
            {
              id: 'd1',
              position: 0,
              name: null,
              weekdays: null,
              updated_at: DAY_STAMP,
              diet_meals: [],
              routine_exercises: [{ ...EXERCISE_ROW, sets: '4' }],
            },
          ],
        },
        error: null,
      },
    ];
    await expect(structureRepository.read('plan-1')).rejects.toBeInstanceOf(AppError);

    replies = [
      {
        data: {
          ...PLAN_ROW,
          plan_days: [
            {
              id: 'd1',
              position: 0,
              name: null,
              weekdays: null,
              updated_at: DAY_STAMP,
              diet_meals: [],
            },
          ],
        },
        error: null,
      },
    ];
    await expect(structureRepository.read('plan-1')).rejects.toBeInstanceOf(AppError);
  });
});

describe('structureRepository.addExercise (T4.12)', () => {
  const DETAILS = {
    sets: 4,
    repsMin: 8,
    repsMax: 12,
    restSeconds: 90,
    targetRpe: 7.5,
    notes: 'Controla la bajada',
  };

  it('añade al final del día y manda SOLO las columnas del GRANT (ni plan ni nombre: los pone el trigger)', async () => {
    replies = [
      { data: [{ position: 2 }], error: null },
      { data: null, error: null },
    ];

    await structureRepository.addExercise('day-1', { exerciseId: 'x1', ...DETAILS });

    expect(from).toHaveBeenNthCalledWith(1, 'routine_exercises');
    expect(eq).toHaveBeenCalledWith('plan_day_id', 'day-1');
    expect(order).toHaveBeenCalledWith('position', { ascending: false });
    expect(limit).toHaveBeenCalledWith(1);
    expect(from).toHaveBeenNthCalledWith(2, 'routine_exercises');
    // Un objeto EXACTO: el nombre y el plan los rellenan los triggers de la migración 005, la app no los escribe.
    expect(insert).toHaveBeenCalledWith({
      plan_day_id: 'day-1',
      position: 3,
      exercise_id: 'x1',
      sets: 4,
      reps_min: 8,
      reps_max: 12,
      rest_seconds: 90,
      target_rpe: 7.5,
      notes: 'Controla la bajada',
    });
  });

  it('el primer ejercicio de un día es la posición 0, y el descanso, el RPE y la nota pueden faltar (null)', async () => {
    replies = [
      { data: [], error: null },
      { data: null, error: null },
    ];

    await structureRepository.addExercise('day-1', {
      exerciseId: 'x1',
      ...DETAILS,
      restSeconds: null,
      targetRpe: null,
      notes: null,
    });

    expect(insert).toHaveBeenCalledWith(
      expect.objectContaining({ position: 0, rest_seconds: null, target_rpe: null, notes: null }),
    );
  });

  it('si la lectura de la posición falla, o devuelve otra forma, no inserta nada', async () => {
    replies = [{ data: null, error: { code: '42501' } }];
    await expect(
      structureRepository.addExercise('day-1', { exerciseId: 'x1', ...DETAILS }),
    ).rejects.toBeInstanceOf(AppError);

    replies = [{ data: [{ position: 'uno' }], error: null }];
    await expect(
      structureRepository.addExercise('day-1', { exerciseId: 'x1', ...DETAILS }),
    ).rejects.toMatchObject({ code: 'unknown' });
    expect(insert).not.toHaveBeenCalled();
  });

  it('un ejercicio ajeno, un plan de dieta o un plan archivado lo rechaza la base y sale como AppError, sin su mensaje', async () => {
    replies = [
      { data: [], error: null },
      { data: null, error: { code: '42501', message: 'exercise not available de Ana' } },
    ];

    const failure = await structureRepository
      .addExercise('day-1', { exerciseId: 'x1', ...DETAILS })
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(AppError);
    expect(JSON.stringify(failure)).not.toContain('Ana');
  });
});

describe('structureRepository.updateExercise (T4.12)', () => {
  it('cambia SOLO series, repeticiones, descanso, RPE y nota (no el ejercicio ni su posición), con la marca leída', async () => {
    replies = [{ data: [{ id: 'e1' }], error: null }];

    await structureRepository.updateExercise(
      'e1',
      { sets: 5, repsMin: 5, repsMax: 5, restSeconds: null, targetRpe: 9, notes: null },
      STAMP,
    );

    expect(from).toHaveBeenCalledWith('routine_exercises');
    expect(update).toHaveBeenCalledWith({
      sets: 5,
      reps_min: 5,
      reps_max: 5,
      rest_seconds: null,
      target_rpe: 9,
      notes: null,
    });
    expect(updateEq).toHaveBeenCalledWith('id', 'e1');
    expect(updateEq).toHaveBeenCalledWith('updated_at', STAMP);
    expect(updateSelect).toHaveBeenCalledWith('id');
  });

  it('un rechazo del servidor (restricción de rango) sale como AppError', async () => {
    replies = [{ data: null, error: { code: '23514' } }];

    await expect(
      structureRepository.updateExercise(
        'e1',
        { sets: 3, repsMin: 8, repsMax: 12, restSeconds: null, targetRpe: null, notes: null },
        STAMP,
      ),
    ).rejects.toBeInstanceOf(AppError);
  });
});

describe('structureRepository.removeExercise (T4.12)', () => {
  it('borra el ejercicio por su id', async () => {
    replies = [{ data: null, error: null }];

    await structureRepository.removeExercise('e1');

    expect(from).toHaveBeenCalledWith('routine_exercises');
    expect(removeEq).toHaveBeenCalledWith('id', 'e1');
  });

  it('un fallo del servidor sale como AppError', async () => {
    replies = [{ data: null, error: { code: '42501' } }];

    await expect(structureRepository.removeExercise('e1')).rejects.toBeInstanceOf(AppError);
  });
});

const EDIT_DETAILS = {
  sets: 3,
  repsMin: 8,
  repsMax: 12,
  restSeconds: null,
  targetRpe: null,
  notes: null,
};

/** Las cinco ediciones «en su sitio»: cada una condiciona la escritura a la marca que se leyó (T4.14, ADR 0041). */
const EDITS: readonly {
  name: string;
  table: string;
  id: string;
  run: (stamp: string) => Promise<void>;
}[] = [
  {
    name: 'updateItemQuantity',
    table: 'diet_meal_items',
    id: 'i1',
    run: (stamp) => structureRepository.updateItemQuantity('i1', 250, stamp),
  },
  {
    name: 'updateExercise',
    table: 'routine_exercises',
    id: 'e1',
    run: (stamp) => structureRepository.updateExercise('e1', EDIT_DETAILS, stamp),
  },
  {
    name: 'updateTargets',
    table: 'plans',
    id: 'plan-1',
    run: (stamp) =>
      structureRepository.updateTargets(
        'plan-1',
        { kcal: 1, proteinG: null, carbsG: null, fatG: null },
        stamp,
      ),
  },
  {
    name: 'updateDay',
    table: 'plan_days',
    id: 'd1',
    run: (stamp) => structureRepository.updateDay('d1', { name: 'x', weekdays: [] }, stamp),
  },
  {
    name: 'updateMeal',
    table: 'diet_meals',
    id: 'm1',
    run: (stamp) => structureRepository.updateMeal('m1', { mealType: 'lunch', label: null }, stamp),
  },
];

describe.each(EDITS)('structureRepository.$name: control de concurrencia (T4.14)', (edit) => {
  it('condiciona la escritura a la fila Y a la marca que se leyó, tal cual (sin convertirla)', async () => {
    replies = [{ data: [{ id: edit.id }], error: null }];

    await edit.run(STAMP);

    expect(from).toHaveBeenCalledTimes(1);
    expect(from).toHaveBeenCalledWith(edit.table);
    expect(updateEq).toHaveBeenCalledTimes(2);
    expect(updateEq).toHaveBeenNthCalledWith(1, 'id', edit.id);
    expect(updateEq).toHaveBeenNthCalledWith(2, 'updated_at', STAMP);
    // Con filas tocadas no hay nada que averiguar.
    expect(maybeSingle).not.toHaveBeenCalled();
  });

  it('sin filas tocadas y con la fila todavía ahí: conflict (otro la cambió, o el plan se archivó)', async () => {
    replies = [
      { data: [], error: null },
      { data: { id: edit.id }, error: null },
    ];

    const failure = await edit.run(STAMP).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(AppError);
    expect(failure).toMatchObject({ code: 'conflict' });
    // La comprobación mira la MISMA fila de la MISMA tabla, sin la marca.
    expect(from).toHaveBeenCalledTimes(2);
    expect(from).toHaveBeenNthCalledWith(2, edit.table);
    expect(select).toHaveBeenCalledWith('id');
    expect(eq).toHaveBeenCalledWith('id', edit.id);
  });

  it('sin filas tocadas y la fila ya no existe (o no es suya): not_found', async () => {
    replies = [
      { data: [], error: null },
      { data: null, error: null },
    ];

    const failure = await edit.run(STAMP).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(AppError);
    expect(failure).toMatchObject({ code: 'not_found' });
  });

  it('una respuesta sin lista de filas cuenta como sin filas tocadas', async () => {
    replies = [
      { data: null, error: null },
      { data: { id: edit.id }, error: null },
    ];

    await expect(edit.run(STAMP)).rejects.toMatchObject({ code: 'conflict' });
  });

  it('si falla la comprobación, sale su error (sin mensaje del servidor) y no se disfraza de conflicto', async () => {
    replies = [
      { data: [], error: null },
      { data: null, error: { code: '42501', message: 'fila de Ana' } },
    ];

    const failure = await edit.run(STAMP).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(AppError);
    expect(failure).not.toMatchObject({ code: 'conflict' });
    expect(JSON.stringify(failure)).not.toContain('Ana');
  });

  it('si falla la propia escritura no se hace la comprobación', async () => {
    replies = [{ data: null, error: { code: '23514' } }];

    await expect(edit.run(STAMP)).rejects.toBeInstanceOf(AppError);
    expect(from).toHaveBeenCalledTimes(1);
    expect(maybeSingle).not.toHaveBeenCalled();
  });
});
