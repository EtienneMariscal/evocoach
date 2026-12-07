import { AppError } from '@/core/errors';
import { getSupabase } from '@/core/supabase';

import {
  WEIGHT_HISTORY_LIMIT,
  bodyMeasurementsRepository,
  type SaveWeightInput,
} from '../body-measurements-repository';

jest.mock('@/core/supabase', () => ({ getSupabase: jest.fn() }));

const mockGetSupabase = jest.mocked(getSupabase);

type Reply = { data: unknown; error: { code?: string; message?: string } | null };

/** Las respuestas en el orden en que las pide el repositorio: cada consulta o escritura consume la siguiente. */
let replies: Reply[];
let from: jest.Mock;
let select: jest.Mock;
let upsert: jest.Mock;
let eq: jest.Mock;
let order: jest.Mock;
let limit: jest.Mock;
let maybeSingle: jest.Mock;

const next = (): Reply => replies.shift() ?? { data: null, error: null };

const INPUT: SaveWeightInput = {
  id: '0193c3a4-7b5e-7a5e-8c3a-1d2e3f405162',
  clientId: 'cli-1',
  localDate: '2026-12-07',
  valueKg: 72.5,
  clientUpdatedAt: '2026-12-07T09:30:00.000Z',
};

beforeEach(() => {
  replies = [];
  const thenable = () => ({
    eq,
    order,
    limit,
    maybeSingle,
    then: (resolve: (r: Reply) => unknown) => resolve(next()),
  });
  eq = jest.fn(thenable);
  order = jest.fn(thenable);
  limit = jest.fn(thenable);
  maybeSingle = jest.fn(() => Promise.resolve(next()));
  select = jest.fn(thenable);
  upsert = jest.fn(() => Promise.resolve(next()));
  from = jest.fn(() => ({ select, upsert }));
  mockGetSupabase
    .mockReset()
    .mockReturnValue({ from } as unknown as ReturnType<typeof getSupabase>);
});

describe('bodyMeasurementsRepository.weightHistory', () => {
  it('pide solo los pesos de ESE cliente, del más reciente al más antiguo y con tope', async () => {
    replies = [{ data: [], error: null }];

    await bodyMeasurementsRepository.weightHistory('cli-1');

    expect(from).toHaveBeenCalledTimes(1);
    expect(from).toHaveBeenCalledWith('body_measurements');
    expect(select).toHaveBeenCalledWith('id, local_date, value');
    expect(eq.mock.calls).toEqual([
      ['client_id', 'cli-1'],
      ['type', 'weight'],
    ]);
    expect(order).toHaveBeenCalledWith('local_date', { ascending: false });
    expect(limit).toHaveBeenCalledWith(WEIGHT_HISTORY_LIMIT);
    expect(WEIGHT_HISTORY_LIMIT).toBe(400);
  });

  it('devuelve los registros con los nombres del dominio', async () => {
    replies = [
      {
        data: [
          { id: 'w-2', local_date: '2026-12-07', value: 72.4 },
          { id: 'w-1', local_date: '2026-12-01', value: 73 },
        ],
        error: null,
      },
    ];

    await expect(bodyMeasurementsRepository.weightHistory('cli-1')).resolves.toEqual([
      { id: 'w-2', localDate: '2026-12-07', valueKg: 72.4 },
      { id: 'w-1', localDate: '2026-12-01', valueKg: 73 },
    ]);
  });

  it('sin pesos devuelve una lista vacía', async () => {
    replies = [{ data: [], error: null }];

    await expect(bodyMeasurementsRepository.weightHistory('cli-1')).resolves.toEqual([]);
  });

  it('una fila con otra forma es un error `unknown`, sin filtrar nada del servidor', async () => {
    for (const data of [
      [{ id: 'w-1', local_date: '2026-12-07', value: '72,4' }],
      [{ id: 'w-1', local_date: '2026-12-07', value: '72.4' }],
      [{ id: 'w-1', local_date: '2026-12-07', value: null }],
      [{ id: 'w-1', local_date: '2026-12-07T10:00:00Z', value: 72 }],
      [{ id: 'w-1', local_date: 'el 2026-12-07', value: 72 }],
      [{ id: 'w-1', local_date: '7 de diciembre', value: 72 }],
      [{ id: 'w-1', local_date: '2026-12-07' }],
      [{ id: 7, local_date: '2026-12-07', value: 72 }],
      [{ id: 'w-1', local_date: '2026-12-07', value: Number.POSITIVE_INFINITY }],
      { id: 'w-1', local_date: '2026-12-07', value: 72 },
    ]) {
      replies = [{ data, error: null }];

      await expect(bodyMeasurementsRepository.weightHistory('cli-1')).rejects.toMatchObject({
        code: 'unknown',
      });
    }
  });

  it('traduce un fallo de la base a su código sin enseñar el mensaje del servidor', async () => {
    replies = [{ data: null, error: { code: '42501', message: 'secreto del servidor' } }];

    const failure = await bodyMeasurementsRepository
      .weightHistory('cli-1')
      .then(() => null)
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(AppError);
    expect(String(failure)).not.toContain('secreto del servidor');
  });

  it('una petición que lanza (sin red) sale como `network`', async () => {
    select.mockImplementationOnce(() => {
      throw new TypeError('Network request failed');
    });

    await expect(bodyMeasurementsRepository.weightHistory('cli-1')).rejects.toMatchObject({
      code: 'network',
    });
  });
});

describe('bodyMeasurementsRepository.saveWeight', () => {
  it('busca la fila de ese cliente, tipo y día y, si no hay, la crea con el id nuevo (upsert por id)', async () => {
    replies = [
      { data: null, error: null },
      { data: null, error: null },
    ];

    await bodyMeasurementsRepository.saveWeight(INPUT);

    expect(from.mock.calls).toEqual([['body_measurements'], ['body_measurements']]);
    expect(select).toHaveBeenCalledWith('id');
    expect(eq.mock.calls).toEqual([
      ['client_id', 'cli-1'],
      ['type', 'weight'],
      ['local_date', '2026-12-07'],
    ]);
    expect(maybeSingle).toHaveBeenCalledTimes(1);
    expect(upsert).toHaveBeenCalledTimes(1);
    expect(upsert).toHaveBeenCalledWith(
      {
        id: INPUT.id,
        client_id: 'cli-1',
        local_date: '2026-12-07',
        type: 'weight',
        value: 72.5,
        client_updated_at: '2026-12-07T09:30:00.000Z',
      },
      { onConflict: 'id' },
    );
  });

  it('si ese día ya tenía peso, actualiza SU fila: usa el id que ya tiene, no el nuevo', async () => {
    replies = [
      { data: { id: 'w-existente' }, error: null },
      { data: null, error: null },
    ];

    await bodyMeasurementsRepository.saveWeight(INPUT);

    expect(upsert).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'w-existente', local_date: '2026-12-07', value: 72.5 }),
      { onConflict: 'id' },
    );
  });

  it('la búsqueda con una forma rara es `unknown` y no escribe nada', async () => {
    for (const data of [{ id: 7 }, { otro: 'x' }, 'w-1', []]) {
      replies = [{ data, error: null }];
      upsert.mockClear();

      await expect(bodyMeasurementsRepository.saveWeight(INPUT)).rejects.toMatchObject({
        code: 'unknown',
      });
      expect(upsert).not.toHaveBeenCalled();
    }
  });

  it('un fallo al buscar lanza su código y no escribe nada', async () => {
    replies = [{ data: null, error: { code: 'PGRST301', message: 'jwt expired' } }];

    await expect(bodyMeasurementsRepository.saveWeight(INPUT)).rejects.toMatchObject({
      code: 'auth',
    });
    expect(upsert).not.toHaveBeenCalled();
  });

  it('otro dispositivo creó ese día entre la búsqueda y la escritura: `conflict` (clave natural)', async () => {
    replies = [
      { data: null, error: null },
      { data: null, error: { code: '23505', message: 'duplicate key' } },
    ];

    await expect(bodyMeasurementsRepository.saveWeight(INPUT)).rejects.toMatchObject({
      code: 'conflict',
    });
  });

  it('un valor o un día que la base rechaza (23514) es `validation`', async () => {
    replies = [
      { data: null, error: null },
      { data: null, error: { code: '23514', message: 'log date is in the future' } },
    ];

    await expect(bodyMeasurementsRepository.saveWeight(INPUT)).rejects.toMatchObject({
      code: 'validation',
    });
  });

  it('una petición de escritura que lanza (sin red) sale como `network`', async () => {
    replies = [{ data: null, error: null }];
    upsert.mockImplementationOnce(() => Promise.reject(new TypeError('Network request failed')));

    await expect(bodyMeasurementsRepository.saveWeight(INPUT)).rejects.toMatchObject({
      code: 'network',
    });
  });
});
