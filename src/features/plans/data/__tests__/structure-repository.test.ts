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
let maybeSingle: jest.Mock;

const next = () => Promise.resolve(replies.shift() ?? { data: null, error: null });

const PLAN_ROW = {
  id: 'plan-1',
  kind: 'diet',
  name: 'Definición',
  status: 'draft',
  client_id: 'cli-1',
  updated_at: '2026-12-04T10:00:00Z',
};

beforeEach(() => {
  replies = [];
  maybeSingle = jest.fn(next);
  limit = jest.fn(next);
  order = jest.fn(() => ({ limit }));
  eq = jest.fn(() => ({ maybeSingle, order }));
  select = jest.fn(() => ({ eq }));
  insert = jest.fn(next);
  from = jest.fn(() => ({ select, insert }));
  mockGetSupabase
    .mockReset()
    .mockReturnValue({ from } as unknown as ReturnType<typeof getSupabase>);
});

describe('structureRepository.read', () => {
  it('lee el plan con sus días y comidas en UNA consulta y los devuelve por orden', async () => {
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
                { id: 'm2', position: 1, meal_type: 'dinner', label: null },
                { id: 'm1', position: 0, meal_type: 'breakfast', label: 'Pronto' },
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
    expect(select.mock.calls[0]?.[0]).toContain('plan_days(id, position, name, diet_meals(');
    expect(eq).toHaveBeenCalledWith('id', 'plan-1');
    expect(structure?.plan).toMatchObject({ id: 'plan-1', kind: 'diet', status: 'draft' });
    expect(structure?.days.map((d) => d.id)).toEqual(['d1', 'd2']);
    expect(structure?.days[0]?.meals).toEqual([
      { id: 'm1', position: 0, mealType: 'breakfast', label: 'Pronto' },
      { id: 'm2', position: 1, mealType: 'dinner', label: null },
    ]);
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
