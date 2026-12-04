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
  updateEq = jest.fn(() => ({ select: updateSelect }));
  update = jest.fn(() => ({ eq: updateEq }));
  removeEq = jest.fn(next);
  remove = jest.fn(() => ({ eq: removeEq }));
  from = jest.fn(() => ({ select, insert, update, delete: remove }));
  mockGetSupabase
    .mockReset()
    .mockReturnValue({ from } as unknown as ReturnType<typeof getSupabase>);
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
              diet_meals: [],
            },
            {
              id: 'd1',
              position: 0,
              name: 'Lunes',
              diet_meals: [
                { id: 'm2', position: 1, meal_type: 'dinner', label: null, diet_meal_items: [] },
                {
                  id: 'm1',
                  position: 0,
                  meal_type: 'breakfast',
                  label: 'Pronto',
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
    expect(columns).toContain('plan_days(id, position, name, diet_meals(');
    expect(columns).toContain(
      'diet_meal_items(id, position, food_id, food_name, quantity_g, kcal,',
    );
    expect(eq).toHaveBeenCalledWith('id', 'plan-1');
    expect(structure?.plan).toMatchObject({ id: 'plan-1', kind: 'diet', status: 'draft' });
    expect(structure?.days.map((d) => d.id)).toEqual(['d1', 'd2']);
    expect(structure?.days[0]?.meals.map((m) => m.id)).toEqual(['m1', 'm2']);
    expect(structure?.days[0]?.meals[0]).toMatchObject({
      mealType: 'breakfast',
      label: 'Pronto',
    });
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
  it('cambia SOLO la cantidad del alimento (el trigger recalcula los macros)', async () => {
    replies = [{ data: [{ id: 'i1' }], error: null }];

    await structureRepository.updateItemQuantity('i1', 250);

    expect(from).toHaveBeenCalledWith('diet_meal_items');
    expect(update).toHaveBeenCalledWith({ quantity_g: 250 });
    expect(updateEq).toHaveBeenCalledWith('id', 'i1');
    expect(updateSelect).toHaveBeenCalledWith('id');
  });

  it('si no toca ninguna fila (plan archivado o alimento ya quitado) lanza not_found', async () => {
    replies = [{ data: [], error: null }];

    const failure = await structureRepository
      .updateItemQuantity('i1', 250)
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(AppError);
    expect(failure).toMatchObject({ code: 'not_found' });
  });

  it('un alimento sin catálogo (23514) o cualquier fallo sale como AppError', async () => {
    replies = [{ data: null, error: { code: '23514' } }];

    await expect(structureRepository.updateItemQuantity('i1', 250)).rejects.toBeInstanceOf(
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
  it('escribe las CUATRO columnas del plan dado, con null donde no hay objetivo', async () => {
    replies = [{ data: [{ id: 'plan-1' }], error: null }];

    await structureRepository.updateTargets('plan-1', {
      kcal: 2000,
      proteinG: null,
      carbsG: 250.5,
      fatG: null,
    });

    expect(from).toHaveBeenCalledWith('plans');
    expect(update).toHaveBeenCalledWith({
      kcal_target: 2000,
      protein_target_g: null,
      carbs_target_g: 250.5,
      fat_target_g: null,
    });
    expect(updateEq).toHaveBeenCalledWith('id', 'plan-1');
    expect(updateSelect).toHaveBeenCalledWith('id');
  });

  it('un cero es un objetivo y se guarda como 0: solo null quita el objetivo', async () => {
    replies = [{ data: [{ id: 'plan-1' }], error: null }];

    await structureRepository.updateTargets('plan-1', {
      kcal: 0,
      proteinG: 0,
      carbsG: 0,
      fatG: 0,
    });

    expect(update).toHaveBeenCalledWith({
      kcal_target: 0,
      protein_target_g: 0,
      carbs_target_g: 0,
      fat_target_g: 0,
    });
  });

  it('si no toca ninguna fila (plan archivado o ajeno) lanza not_found', async () => {
    replies = [{ data: [], error: null }];

    const failure = await structureRepository
      .updateTargets('plan-1', { kcal: 1, proteinG: null, carbsG: null, fatG: null })
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(AppError);
    expect(failure).toMatchObject({ code: 'not_found' });
  });

  it('un rechazo del servidor (restricción de rango, plan archivado) sale como AppError, sin su mensaje', async () => {
    replies = [{ data: null, error: { code: '23514', message: 'plan de Ana' } }];

    const failure = await structureRepository
      .updateTargets('plan-1', { kcal: 99999, proteinG: null, carbsG: null, fatG: null })
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(AppError);
    expect(JSON.stringify(failure)).not.toContain('Ana');
  });
});
