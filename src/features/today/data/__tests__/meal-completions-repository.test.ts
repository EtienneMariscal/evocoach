import { AppError } from '@/core/errors';
import { getSupabase } from '@/core/supabase';

import { mealCompletionsRepository, type MarkMealDoneInput } from '../meal-completions-repository';

jest.mock('@/core/supabase', () => ({ getSupabase: jest.fn() }));

const mockGetSupabase = jest.mocked(getSupabase);

type Reply = { data: unknown; error: { code?: string; message?: string } | null };

let reply: Reply;
let from: jest.Mock;
let select: jest.Mock;
let upsert: jest.Mock;
let remove: jest.Mock;
let eq: jest.Mock;
let gte: jest.Mock;
let lte: jest.Mock;

const INPUT: MarkMealDoneInput = {
  id: '0193c3a4-7b5e-7a5e-8c3a-1d2e3f405162',
  clientId: 'cli-1',
  planId: 'plan-1',
  mealId: 'meal-1',
  localDate: '2026-12-07',
  clientUpdatedAt: '2026-12-07T09:30:00.000Z',
};

beforeEach(() => {
  reply = { data: null, error: null };
  const settle = (resolve: (r: Reply) => unknown) => resolve(reply);
  lte = jest.fn(() => ({ then: settle }));
  gte = jest.fn(() => ({ lte, then: settle }));
  eq = jest.fn(() => ({ eq, gte, then: settle }));
  select = jest.fn(() => ({ eq }));
  upsert = jest.fn(() => Promise.resolve(reply));
  remove = jest.fn(() => ({ eq }));
  from = jest.fn(() => ({ select, upsert, delete: remove }));
  mockGetSupabase
    .mockReset()
    .mockReturnValue({ from } as unknown as ReturnType<typeof getSupabase>);
});

describe('mealCompletionsRepository.forDate', () => {
  it('pide solo las marcas de ESE cliente en ESE día, y solo las columnas que usa la pantalla', async () => {
    reply = { data: [], error: null };

    await mealCompletionsRepository.forDate('cli-1', '2026-12-07');

    expect(from).toHaveBeenCalledTimes(1);
    expect(from).toHaveBeenCalledWith('meal_completions');
    expect(select).toHaveBeenCalledWith('id, meal_id, status');
    expect(eq.mock.calls).toEqual([
      ['client_id', 'cli-1'],
      ['local_date', '2026-12-07'],
    ]);
  });

  it('devuelve las marcas con los nombres del dominio', async () => {
    reply = {
      data: [
        { id: 'c-1', meal_id: 'm-1', status: 'done' },
        { id: 'c-2', meal_id: 'm-2', status: 'skipped' },
      ],
      error: null,
    };

    await expect(mealCompletionsRepository.forDate('cli-1', '2026-12-07')).resolves.toEqual([
      { id: 'c-1', mealId: 'm-1', status: 'done' },
      { id: 'c-2', mealId: 'm-2', status: 'skipped' },
    ]);
  });

  it('sin marcas devuelve una lista vacía', async () => {
    reply = { data: [], error: null };

    await expect(mealCompletionsRepository.forDate('cli-1', '2026-12-07')).resolves.toEqual([]);
  });

  it('una fila con otra forma o un estado desconocido es un error `unknown`, sin filtrar nada del servidor', async () => {
    for (const data of [
      [{ id: 'c-1', meal_id: 'm-1', status: 'eaten' }],
      [{ id: 'c-1', status: 'done' }],
      [{ id: 7, meal_id: 'm-1', status: 'done' }],
      { id: 'c-1', meal_id: 'm-1', status: 'done' },
    ]) {
      reply = { data, error: null };

      await expect(mealCompletionsRepository.forDate('cli-1', '2026-12-07')).rejects.toMatchObject({
        code: 'unknown',
      });
    }
  });

  it('traduce un fallo de la base a su código sin enseñar el mensaje del servidor', async () => {
    reply = { data: null, error: { code: '42501', message: 'secreto del servidor' } };

    const failure = await mealCompletionsRepository
      .forDate('cli-1', '2026-12-07')
      .then(() => null)
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(AppError);
    expect(String(failure)).not.toContain('secreto del servidor');
  });
});

describe('mealCompletionsRepository.markDone', () => {
  it('hace un upsert por id con los siete campos que da la migración 008 y el estado hecha', async () => {
    await mealCompletionsRepository.markDone(INPUT);

    expect(from).toHaveBeenCalledWith('meal_completions');
    expect(upsert).toHaveBeenCalledTimes(1);
    expect(upsert).toHaveBeenCalledWith(
      {
        id: INPUT.id,
        client_id: 'cli-1',
        plan_id: 'plan-1',
        meal_id: 'meal-1',
        local_date: '2026-12-07',
        status: 'done',
        client_updated_at: '2026-12-07T09:30:00.000Z',
      },
      { onConflict: 'id' },
    );
  });

  it('un fallo de la base lanza el código de su error (conflicto de la clave natural)', async () => {
    reply = { data: null, error: { code: '23505', message: 'duplicate key' } };

    await expect(mealCompletionsRepository.markDone(INPUT)).rejects.toMatchObject({
      code: 'conflict',
    });
  });

  it('la política de RLS que rechaza (plan ya archivado) es `forbidden`', async () => {
    reply = {
      data: null,
      error: {
        code: '42501',
        message: 'new row violates row-level security policy for table "meal_completions"',
      },
    };

    await expect(mealCompletionsRepository.markDone(INPUT)).rejects.toMatchObject({
      code: 'forbidden',
    });
  });

  it('una petición que lanza (sin red) sale como `network`', async () => {
    upsert.mockImplementationOnce(() => Promise.reject(new TypeError('Network request failed')));

    await expect(mealCompletionsRepository.markDone(INPUT)).rejects.toMatchObject({
      code: 'network',
    });
  });
});

describe('mealCompletionsRepository.unmark', () => {
  it('borra la fila por su id y nada más', async () => {
    await mealCompletionsRepository.unmark('c-1');

    expect(from).toHaveBeenCalledWith('meal_completions');
    expect(remove).toHaveBeenCalledTimes(1);
    expect(eq.mock.calls).toEqual([['id', 'c-1']]);
  });

  it('si la fila ya no está no es un error (borrar cero filas no falla)', async () => {
    reply = { data: null, error: null };

    await expect(mealCompletionsRepository.unmark('c-1')).resolves.toBeUndefined();
  });

  it('un fallo de la base lanza el código de su error', async () => {
    reply = { data: null, error: { code: '23503', message: 'x' } };

    await expect(mealCompletionsRepository.unmark('c-1')).rejects.toMatchObject({
      code: 'conflict',
    });
  });
});

describe('mealCompletionsRepository.forPeriod', () => {
  it('pide las marcas de ESE cliente entre los dos días (incluidos), con el día de cada una', async () => {
    reply = { data: [], error: null };

    await mealCompletionsRepository.forPeriod('cli-1', '2026-12-01', '2026-12-08');

    expect(from).toHaveBeenCalledTimes(1);
    expect(from).toHaveBeenCalledWith('meal_completions');
    expect(select).toHaveBeenCalledWith('meal_id, local_date, status');
    // La RLS deja leer también al profesional vinculado: hay que pedir las del propio cliente.
    expect(eq.mock.calls).toEqual([['client_id', 'cli-1']]);
    expect(gte).toHaveBeenCalledWith('local_date', '2026-12-01');
    expect(lte).toHaveBeenCalledWith('local_date', '2026-12-08');
  });

  it('devuelve las marcas con los nombres del dominio y su día', async () => {
    reply = {
      data: [
        { meal_id: 'm-1', local_date: '2026-12-01', status: 'done' },
        { meal_id: 'm-2', local_date: '2026-12-02', status: 'skipped' },
      ],
      error: null,
    };

    await expect(
      mealCompletionsRepository.forPeriod('cli-1', '2026-12-01', '2026-12-08'),
    ).resolves.toEqual([
      { mealId: 'm-1', localDate: '2026-12-01', status: 'done' },
      { mealId: 'm-2', localDate: '2026-12-02', status: 'skipped' },
    ]);
  });

  it('sin marcas devuelve una lista vacía', async () => {
    reply = { data: [], error: null };

    await expect(
      mealCompletionsRepository.forPeriod('cli-1', '2026-12-01', '2026-12-08'),
    ).resolves.toEqual([]);
  });

  it.each([
    ['con un estado que no existe', { meal_id: 'm-1', local_date: '2026-12-01', status: 'x' }],
    [
      'con una fecha que no es «aaaa-mm-dd»',
      { meal_id: 'm-1', local_date: '1/12/2026', status: 'done' },
    ],
    ['sin el día', { meal_id: 'm-1', status: 'done' }],
    ['sin la comida', { local_date: '2026-12-01', status: 'done' }],
  ])('una marca %s es un fallo desconocido', async (_name, row) => {
    reply = { data: [row], error: null };

    await expect(
      mealCompletionsRepository.forPeriod('cli-1', '2026-12-01', '2026-12-08'),
    ).rejects.toMatchObject({ code: 'unknown' });
  });

  it('un fallo de la consulta sale como AppError', async () => {
    reply = { data: null, error: { code: '08006', message: 'red' } };

    await expect(
      mealCompletionsRepository.forPeriod('cli-1', '2026-12-01', '2026-12-08'),
    ).rejects.toBeInstanceOf(AppError);
  });
});
