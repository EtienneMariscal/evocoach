import { AppError } from '@/core/errors';
import { enqueueSyncWrite } from '@/core/offline';
import { getSupabase } from '@/core/supabase';

import {
  MEASUREMENT_HISTORY_LIMIT,
  RECENT_MEASUREMENTS_LIMIT,
  WEIGHT_HISTORY_LIMIT,
  bodyMeasurementsRepository,
  type SaveMeasurementInput,
  type SaveWeightInput,
} from '../body-measurements-repository';

jest.mock('@/core/supabase', () => ({ getSupabase: jest.fn() }));
jest.mock('@/core/offline', () => ({ enqueueSyncWrite: jest.fn() }));

const mockGetSupabase = jest.mocked(getSupabase);
const mockEnqueue = jest.mocked(enqueueSyncWrite);

type Reply = { data: unknown; error: { code?: string; message?: string } | null };

/** Las respuestas en el orden en que las pide el repositorio: cada consulta o escritura consume la siguiente. */
let replies: Reply[];
let from: jest.Mock;
let select: jest.Mock;
let upsert: jest.Mock;
let eq: jest.Mock;
let neq: jest.Mock;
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
  mockEnqueue.mockReset().mockResolvedValue(undefined);
  replies = [];
  const thenable = () => ({
    eq,
    neq,
    order,
    limit,
    maybeSingle,
    then: (resolve: (r: Reply) => unknown) => resolve(next()),
  });
  eq = jest.fn(thenable);
  neq = jest.fn(thenable);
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
  it('guarda en la cola una medida de tipo weight con el estado COMPLETO (el id es la clave de idempotencia)', async () => {
    await bodyMeasurementsRepository.saveWeight(INPUT);

    expect(mockEnqueue).toHaveBeenCalledTimes(1);
    expect(mockEnqueue).toHaveBeenCalledWith('cli-1', {
      entity: 'measurement',
      op: 'upsert',
      payload: {
        id: INPUT.id,
        type: 'weight',
        local_date: '2026-12-07',
        value: 72.5,
        client_updated_at: '2026-12-07T09:30:00.000Z',
      },
    });
  });

  it('no toca la base (ni busca antes la fila del día): el envío es de la cola, que manda solo lo que pide la RPC', async () => {
    await bodyMeasurementsRepository.saveWeight(INPUT);

    expect(from).not.toHaveBeenCalled();
    const write = mockEnqueue.mock.calls[0]?.[1];
    expect(Object.keys(write?.payload ?? {}).sort()).toEqual([
      'client_updated_at',
      'id',
      'local_date',
      'type',
      'value',
    ]);
  });

  it('si no se pudo guardar en el dispositivo lanza ese error tal cual (local_storage), sin esconderlo', async () => {
    mockEnqueue.mockRejectedValueOnce(new AppError('local_storage'));

    await expect(bodyMeasurementsRepository.saveWeight(INPUT)).rejects.toMatchObject({
      code: 'local_storage',
    });
  });
});

describe('bodyMeasurementsRepository.measurementHistory', () => {
  it('pide solo las medidas de ESE tipo y de ESE cliente, del más reciente al más antiguo y con tope', async () => {
    replies = [{ data: [], error: null }];

    await bodyMeasurementsRepository.measurementHistory('cli-1', 'waist');

    expect(from).toHaveBeenCalledTimes(1);
    expect(from).toHaveBeenCalledWith('body_measurements');
    expect(select).toHaveBeenCalledWith('id, local_date, value');
    expect(eq.mock.calls).toEqual([
      ['client_id', 'cli-1'],
      ['type', 'waist'],
    ]);
    expect(order).toHaveBeenCalledWith('local_date', { ascending: false });
    expect(limit).toHaveBeenCalledWith(MEASUREMENT_HISTORY_LIMIT);
    expect(MEASUREMENT_HISTORY_LIMIT).toBe(400);
  });

  it('pide el tipo que se le dice, cada vez', async () => {
    for (const type of ['hip', 'chest', 'arm', 'thigh', 'body_fat_pct'] as const) {
      eq.mockClear();
      replies = [{ data: [], error: null }];

      await bodyMeasurementsRepository.measurementHistory('cli-1', type);

      expect(eq.mock.calls[1]).toEqual(['type', type]);
    }
  });

  it('devuelve los registros con los nombres del dominio y el tipo pedido', async () => {
    replies = [
      {
        data: [
          { id: 'm-2', local_date: '2026-12-07', value: 81.5 },
          { id: 'm-1', local_date: '2026-12-01', value: 82 },
        ],
        error: null,
      },
    ];

    await expect(bodyMeasurementsRepository.measurementHistory('cli-1', 'hip')).resolves.toEqual([
      { id: 'm-2', type: 'hip', localDate: '2026-12-07', value: 81.5 },
      { id: 'm-1', type: 'hip', localDate: '2026-12-01', value: 82 },
    ]);
  });

  it('sin medidas devuelve una lista vacía', async () => {
    replies = [{ data: [], error: null }];

    await expect(bodyMeasurementsRepository.measurementHistory('cli-1', 'waist')).resolves.toEqual(
      [],
    );
  });

  it('una fila con otra forma es un error `unknown`', async () => {
    for (const data of [
      [{ id: 'm-1', local_date: '2026-12-07', value: '81,5' }],
      [{ id: 'm-1', local_date: '2026-12-07', value: null }],
      [{ id: 'm-1', local_date: '7 de diciembre', value: 81 }],
      [{ id: 'm-1', local_date: '2026-12-07' }],
      [{ id: 7, local_date: '2026-12-07', value: 81 }],
      { id: 'm-1', local_date: '2026-12-07', value: 81 },
    ]) {
      replies = [{ data, error: null }];

      await expect(
        bodyMeasurementsRepository.measurementHistory('cli-1', 'waist'),
      ).rejects.toMatchObject({ code: 'unknown' });
    }
  });

  it('traduce un fallo de la base a su código sin enseñar el mensaje del servidor', async () => {
    replies = [{ data: null, error: { code: '42501', message: 'secreto del servidor' } }];

    const failure = await bodyMeasurementsRepository
      .measurementHistory('cli-1', 'waist')
      .then(() => null)
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(AppError);
    expect(String(failure)).not.toContain('secreto del servidor');
  });
});

describe('bodyMeasurementsRepository.recentMeasurements', () => {
  it('pide de una vez todas las medidas de ESE cliente menos el peso, las más recientes', async () => {
    replies = [
      { data: [{ id: 'm', type: 'hip', local_date: '2026-12-07', value: 98 }], error: null },
    ];

    await expect(bodyMeasurementsRepository.recentMeasurements('cli-1')).resolves.toEqual([
      { id: 'm', type: 'hip', localDate: '2026-12-07', value: 98 },
    ]);
    expect(from.mock.calls).toEqual([['body_measurements']]);
    expect(select).toHaveBeenCalledWith('id, type, local_date, value');
    expect(eq.mock.calls).toEqual([['client_id', 'cli-1']]);
    expect(neq.mock.calls).toEqual([['type', 'weight']]);
    expect(order).toHaveBeenCalledWith('local_date', { ascending: false });
    expect(limit).toHaveBeenCalledWith(RECENT_MEASUREMENTS_LIMIT);
  });

  it('un tipo que no es una medida es un error `unknown`', async () => {
    replies = [
      { data: [{ id: 'm', type: 'weight', local_date: '2026-12-07', value: 98 }], error: null },
    ];

    await expect(bodyMeasurementsRepository.recentMeasurements('cli-1')).rejects.toMatchObject({
      code: 'unknown',
    });
  });
});

describe('bodyMeasurementsRepository.saveMeasurement', () => {
  const MEASUREMENT: SaveMeasurementInput = {
    id: '0193c3a4-7b5e-7a5e-8c3a-1d2e3f405162',
    clientId: 'cli-1',
    type: 'waist',
    localDate: '2026-12-07',
    value: 81.5,
    clientUpdatedAt: '2026-12-07T09:30:00.000Z',
  };

  it('guarda en la cola la medida con SU tipo y el estado completo (no con otro tipo)', async () => {
    await bodyMeasurementsRepository.saveMeasurement(MEASUREMENT);
    await bodyMeasurementsRepository.saveMeasurement({
      ...MEASUREMENT,
      type: 'body_fat_pct',
      value: 18,
    });

    expect(mockEnqueue).toHaveBeenCalledTimes(2);
    expect(mockEnqueue).toHaveBeenNthCalledWith(1, 'cli-1', {
      entity: 'measurement',
      op: 'upsert',
      payload: {
        id: MEASUREMENT.id,
        type: 'waist',
        local_date: '2026-12-07',
        value: 81.5,
        client_updated_at: '2026-12-07T09:30:00.000Z',
      },
    });
    expect(mockEnqueue.mock.calls[1]?.[1]).toMatchObject({
      payload: { type: 'body_fat_pct', value: 18 },
    });
  });

  it('no toca la base: ni busca antes la fila ni escribe en la tabla', async () => {
    await bodyMeasurementsRepository.saveMeasurement(MEASUREMENT);

    expect(from).not.toHaveBeenCalled();
    expect(upsert).not.toHaveBeenCalled();
  });

  it('si no se pudo guardar en el dispositivo lanza local_storage', async () => {
    mockEnqueue.mockRejectedValueOnce(new AppError('local_storage'));

    await expect(bodyMeasurementsRepository.saveMeasurement(MEASUREMENT)).rejects.toMatchObject({
      code: 'local_storage',
    });
  });
});
