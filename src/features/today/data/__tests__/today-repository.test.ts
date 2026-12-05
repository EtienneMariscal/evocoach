import { AppError } from '@/core/errors';
import { getSupabase } from '@/core/supabase';
import { toLocalDate } from '@/core/utils/local-date';

import { todayRepository } from '../today-repository';

jest.mock('@/core/supabase', () => ({ getSupabase: jest.fn() }));

const mockGetSupabase = jest.mocked(getSupabase);

type Reply = { data: unknown; error: { code?: string; message?: string } | null };

let reply: Reply;
let from: jest.Mock;
let select: jest.Mock;
let eq: jest.Mock;
let maybeSingle: jest.Mock;

const PUBLISHED_AT = '2026-12-05T10:30:00.123456+00:00';

const ITEM_ROW = {
  id: 'i1',
  position: 0,
  food_name: 'Avena integral',
  quantity_g: 50,
  kcal: 190,
  protein_g: 6.5,
  carbs_g: 30,
  fat_g: 3.5,
  fiber_g: 5,
};

const PLAN_ROW = {
  id: 'plan-1',
  name: 'Dieta de definición',
  starts_on: null,
  published_at: PUBLISHED_AT,
  plan_days: [],
};

beforeEach(() => {
  reply = { data: null, error: null };
  maybeSingle = jest.fn(() => Promise.resolve(reply));
  eq = jest.fn(() => ({ eq, maybeSingle }));
  select = jest.fn(() => ({ eq }));
  from = jest.fn(() => ({ select }));
  mockGetSupabase
    .mockReset()
    .mockReturnValue({ from } as unknown as ReturnType<typeof getSupabase>);
});

describe('todayRepository.activeDiet', () => {
  it('pide SOLO la dieta activa de ese cliente, con todo embebido en una consulta', async () => {
    await todayRepository.activeDiet('cli-1');

    expect(from).toHaveBeenCalledTimes(1);
    expect(from).toHaveBeenCalledWith('plans');
    expect(select).toHaveBeenCalledTimes(1);
    expect(String(select.mock.calls[0]?.[0])).toBe(
      'id, name, starts_on, published_at, plan_days(id, position, name, weekdays, diet_meals(id, position, meal_type, label, diet_meal_items(id, position, food_name, quantity_g, kcal, protein_g, carbs_g, fat_g, fiber_g)))',
    );
    // La RLS deja leer también el histórico (archivados): hay que pedir el activo, y de dieta, y del propio cliente.
    expect(eq.mock.calls).toEqual([
      ['client_id', 'cli-1'],
      ['kind', 'diet'],
      ['status', 'active'],
    ]);
    expect(maybeSingle).toHaveBeenCalledTimes(1);
  });

  it('sin dieta vigente devuelve null', async () => {
    reply = { data: null, error: null };

    await expect(todayRepository.activeDiet('cli-1')).resolves.toBeNull();
  });

  it('un plan sin días sale con la lista de días vacía', async () => {
    reply = { data: PLAN_ROW, error: null };

    await expect(todayRepository.activeDiet('cli-1')).resolves.toEqual({
      id: 'plan-1',
      name: 'Dieta de definición',
      startsOn: null,
      publishedOn: toLocalDate(new Date(PUBLISHED_AT)),
      days: [],
    });
  });

  it('lo devuelve todo por orden de posición y con los nombres del dominio', async () => {
    reply = {
      data: {
        ...PLAN_ROW,
        starts_on: '2026-12-07',
        plan_days: [
          { id: 'd2', position: 1, name: null, weekdays: null, diet_meals: [] },
          {
            id: 'd1',
            position: 0,
            name: 'Lunes',
            weekdays: [1, 3],
            diet_meals: [
              {
                id: 'm2',
                position: 1,
                meal_type: 'dinner',
                label: null,
                diet_meal_items: [],
              },
              {
                id: 'm1',
                position: 0,
                meal_type: 'breakfast',
                label: 'Pronto',
                diet_meal_items: [{ ...ITEM_ROW, id: 'i2', position: 3, fiber_g: null }, ITEM_ROW],
              },
            ],
          },
        ],
      },
      error: null,
    };

    const plan = await todayRepository.activeDiet('cli-1');

    expect(plan?.startsOn).toBe('2026-12-07');
    expect(plan?.days.map((day) => day.id)).toEqual(['d1', 'd2']);
    expect(plan?.days[0]).toMatchObject({ name: 'Lunes', weekdays: [1, 3] });
    // Sin días de la semana en la base (`null`) es una lista vacía, no `null`.
    expect(plan?.days[1]?.weekdays).toEqual([]);
    expect(plan?.days[0]?.meals.map((meal) => meal.id)).toEqual(['m1', 'm2']);
    expect(plan?.days[0]?.meals[0]).toMatchObject({ mealType: 'breakfast', label: 'Pronto' });
    // Los macros son los que copió la base (la fibra `null` = sin dato), por orden de posición.
    expect(plan?.days[0]?.meals[0]?.items).toEqual([
      {
        id: 'i1',
        position: 0,
        foodName: 'Avena integral',
        quantityG: 50,
        kcal: 190,
        proteinG: 6.5,
        carbsG: 30,
        fatG: 3.5,
        fiberG: 5,
      },
      {
        id: 'i2',
        position: 3,
        foodName: 'Avena integral',
        quantityG: 50,
        kcal: 190,
        proteinG: 6.5,
        carbsG: 30,
        fatG: 3.5,
        fiberG: null,
      },
    ]);
  });

  it('el día de publicación es el del dispositivo, no el de UTC', async () => {
    reply = { data: { ...PLAN_ROW, published_at: '2026-12-05T23:30:00Z' }, error: null };

    const plan = await todayRepository.activeDiet('cli-1');

    expect(plan?.publishedOn).toBe(toLocalDate(new Date('2026-12-05T23:30:00Z')));
  });

  it.each([
    ['sin nombre', { ...PLAN_ROW, name: undefined }],
    [
      'con un tipo de comida que no existe',
      {
        ...PLAN_ROW,
        plan_days: [
          {
            id: 'd1',
            position: 0,
            name: null,
            weekdays: null,
            diet_meals: [
              { id: 'm1', position: 0, meal_type: 'brunch', label: null, diet_meal_items: [] },
            ],
          },
        ],
      },
    ],
    [
      'con macros que no son números',
      {
        ...PLAN_ROW,
        plan_days: [
          {
            id: 'd1',
            position: 0,
            name: null,
            weekdays: null,
            diet_meals: [
              {
                id: 'm1',
                position: 0,
                meal_type: 'lunch',
                label: null,
                diet_meal_items: [{ ...ITEM_ROW, kcal: '190' }],
              },
            ],
          },
        ],
      },
    ],
    ['sin fecha de publicación', { ...PLAN_ROW, published_at: null }],
    ['con una fecha de publicación que no es fecha', { ...PLAN_ROW, published_at: 'ayer' }],
  ])('una respuesta %s es un error desconocido', async (_name, data) => {
    reply = { data, error: null };

    await expect(todayRepository.activeDiet('cli-1')).rejects.toMatchObject({ code: 'unknown' });
  });

  it('traduce el error del servidor a un AppError, sin conservar su mensaje', async () => {
    reply = { data: null, error: { code: '42501', message: 'secreto del servidor' } };

    const failure = await todayRepository.activeDiet('cli-1').catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(AppError);
    expect(JSON.stringify(failure)).not.toContain('secreto del servidor');
  });

  it('un fallo de red al preguntar sale como network', async () => {
    maybeSingle.mockRejectedValue(new TypeError('Network request failed'));

    await expect(todayRepository.activeDiet('cli-1')).rejects.toMatchObject({ code: 'network' });
  });
});
