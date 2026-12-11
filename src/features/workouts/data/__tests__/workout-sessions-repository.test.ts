import { AppError } from '@/core/errors';
import { enqueueSyncWrite } from '@/core/offline';
import { getSupabase } from '@/core/supabase';

import { WORKOUT_HISTORY_LIMIT } from '../../domain/history';
import {
  RECENT_WORKOUTS_LIMIT,
  workoutSessionsRepository,
  type DiscardSessionInput,
  type FinishSessionInput,
  type RemoveSetInput,
  type SaveSetInput,
  type StartSessionInput,
} from '../workout-sessions-repository';

jest.mock('@/core/supabase', () => ({ getSupabase: jest.fn() }));
jest.mock('@/core/offline', () => ({ enqueueSyncWrite: jest.fn() }));

const mockGetSupabase = jest.mocked(getSupabase);
const mockEnqueue = jest.mocked(enqueueSyncWrite);

type Reply = { data: unknown; error: { code?: string; message?: string } | null };

let reply: Reply;
let from: jest.Mock;
let select: jest.Mock;
let upsert: jest.Mock;
let update: jest.Mock;
let selectRows: jest.Mock;
let remove: jest.Mock;
let eq: jest.Mock;
let order: jest.Mock;
let limit: jest.Mock;
let gte: jest.Mock;
let lte: jest.Mock;
let maybeSingle: jest.Mock;

const START: StartSessionInput = {
  id: '0193c3a4-7b5e-7a5e-8c3a-1d2e3f405162',
  clientId: 'cli-1',
  planDayId: 'day-1',
  localDate: '2026-12-09',
  startedAt: '2026-12-09T09:30:00.000Z',
  clientUpdatedAt: '2026-12-09T09:30:00.000Z',
};

const FINISH: FinishSessionInput = {
  id: 'log-1',
  clientId: 'cli-1',
  planDayId: 'day-1',
  localDate: '2026-12-09',
  startedAt: '2026-12-09T09:30:00.000Z',
  finishedAt: '2026-12-09T10:15:00.000Z',
  // Distinta de la hora de fin: son dos horas (la del entreno, ya acotada, y la de la escritura).
  clientUpdatedAt: '2026-12-09T10:15:02.000Z',
};

const SAVE: SaveSetInput = {
  id: '0193c3a4-7b5e-7a5e-8c3a-1d2e3f405163',
  clientId: 'cli-1',
  workoutLogId: 'log-1',
  routineExerciseId: 'e1',
  setIndex: 2,
  reps: 8,
  weightKg: 72.5,
  rpe: 7.5,
  clientUpdatedAt: '2026-12-09T09:35:00.000Z',
};

const SET_ROW = {
  id: 's1',
  routine_exercise_id: 'e1',
  set_index: 1,
  reps: 8,
  weight_kg: 72.5,
  rpe: 7.5,
};

const LOG_ROW = {
  id: 'log-1',
  plan_day_id: 'day-1',
  local_date: '2026-12-09',
  status: 'in_progress',
  started_at: '2026-12-09T09:30:00.000Z',
  finished_at: null,
  workout_set_logs: [SET_ROW],
};

beforeEach(() => {
  mockEnqueue.mockReset().mockResolvedValue(undefined);
  reply = { data: null, error: null };
  maybeSingle = jest.fn(() => Promise.resolve(reply));
  limit = jest.fn(() => Promise.resolve(reply));
  order = jest.fn(() => ({ order, limit }));
  selectRows = jest.fn(() => Promise.resolve(reply));
  lte = jest.fn(() => ({ then: (resolve: (r: Reply) => unknown) => resolve(reply) }));
  gte = jest.fn(() => ({ lte }));
  eq = jest.fn(() => ({
    eq,
    order,
    gte,
    maybeSingle,
    select: selectRows,
    then: (resolve: (r: Reply) => unknown) => resolve(reply),
  }));
  select = jest.fn(() => ({ eq }));
  upsert = jest.fn(() => Promise.resolve(reply));
  update = jest.fn(() => ({ eq }));
  remove = jest.fn(() => ({ eq }));
  from = jest.fn(() => ({ select, upsert, update, delete: remove }));
  mockGetSupabase
    .mockReset()
    .mockReturnValue({ from } as unknown as ReturnType<typeof getSupabase>);
});

describe('workoutSessionsRepository.read', () => {
  it('pide el entreno de ESE cliente con sus series embebidas, en una consulta', async () => {
    reply = { data: LOG_ROW, error: null };

    await workoutSessionsRepository.read('cli-1', 'log-1');

    expect(from).toHaveBeenCalledTimes(1);
    expect(from).toHaveBeenCalledWith('workout_logs');
    expect(select).toHaveBeenCalledWith(
      'id, plan_day_id, local_date, status, started_at, finished_at, workout_set_logs(id, routine_exercise_id, set_index, reps, weight_kg, rpe)',
    );
    // La RLS deja leer también al profesional vinculado: hay que pedir el del propio cliente.
    expect(eq.mock.calls).toEqual([
      ['id', 'log-1'],
      ['client_id', 'cli-1'],
    ]);
    expect(maybeSingle).toHaveBeenCalledTimes(1);
  });

  it('lo traduce a un entreno con sus series', async () => {
    reply = { data: LOG_ROW, error: null };

    await expect(workoutSessionsRepository.read('cli-1', 'log-1')).resolves.toEqual({
      id: 'log-1',
      planDayId: 'day-1',
      localDate: '2026-12-09',
      status: 'in_progress',
      startedAt: '2026-12-09T09:30:00.000Z',
      finishedAt: null,
      sets: [{ id: 's1', routineExerciseId: 'e1', setIndex: 1, reps: 8, weightKg: 72.5, rpe: 7.5 }],
    });
  });

  it('un entreno terminado trae las dos horas', async () => {
    reply = {
      data: { ...LOG_ROW, status: 'completed', finished_at: '2026-12-09T10:15:00.000Z' },
      error: null,
    };

    await expect(workoutSessionsRepository.read('cli-1', 'log-1')).resolves.toMatchObject({
      status: 'completed',
      startedAt: '2026-12-09T09:30:00.000Z',
      finishedAt: '2026-12-09T10:15:00.000Z',
    });
  });

  it('un entreno omitido llega sin horas (null)', async () => {
    reply = {
      data: { ...LOG_ROW, status: 'skipped', started_at: null, finished_at: null },
      error: null,
    };

    await expect(workoutSessionsRepository.read('cli-1', 'log-1')).resolves.toMatchObject({
      startedAt: null,
      finishedAt: null,
    });
  });

  it('una hora que no es un texto es un fallo desconocido', async () => {
    reply = { data: { ...LOG_ROW, started_at: 12345 }, error: null };

    await expect(workoutSessionsRepository.read('cli-1', 'log-1')).rejects.toMatchObject({
      code: 'unknown',
    });
  });

  it('una serie sin carga ni RPE llega con null', async () => {
    reply = {
      data: { ...LOG_ROW, workout_set_logs: [{ ...SET_ROW, weight_kg: null, rpe: null }] },
      error: null,
    };

    const session = await workoutSessionsRepository.read('cli-1', 'log-1');

    expect(session?.sets[0]).toMatchObject({ weightKg: null, rpe: null });
  });

  it('un entreno sin series devuelve una lista vacía', async () => {
    reply = { data: { ...LOG_ROW, workout_set_logs: [] }, error: null };

    await expect(workoutSessionsRepository.read('cli-1', 'log-1')).resolves.toMatchObject({
      sets: [],
    });
  });

  it('un entreno que no existe devuelve null', async () => {
    reply = { data: null, error: null };

    await expect(workoutSessionsRepository.read('cli-1', 'log-1')).resolves.toBeNull();
  });

  it('una forma inesperada de respuesta es un fallo desconocido', async () => {
    reply = { data: { ...LOG_ROW, status: 'borrado' }, error: null };

    await expect(workoutSessionsRepository.read('cli-1', 'log-1')).rejects.toMatchObject({
      code: 'unknown',
    });
  });

  it('un entreno terminado o saltado conserva su estado', async () => {
    reply = { data: { ...LOG_ROW, status: 'completed' }, error: null };
    await expect(workoutSessionsRepository.read('cli-1', 'log-1')).resolves.toMatchObject({
      status: 'completed',
    });

    reply = { data: { ...LOG_ROW, status: 'skipped' }, error: null };
    await expect(workoutSessionsRepository.read('cli-1', 'log-1')).resolves.toMatchObject({
      status: 'skipped',
    });
  });

  it('una fecha que no es «aaaa-mm-dd» es un fallo desconocido', async () => {
    reply = { data: { ...LOG_ROW, local_date: '9/12/2026' }, error: null };

    await expect(workoutSessionsRepository.read('cli-1', 'log-1')).rejects.toMatchObject({
      code: 'unknown',
    });
  });

  it('una respuesta sin la lista de series es un fallo desconocido (no un entreno vacío)', async () => {
    const { workout_set_logs: _unused, ...withoutSets } = LOG_ROW;
    reply = { data: withoutSets, error: null };

    await expect(workoutSessionsRepository.read('cli-1', 'log-1')).rejects.toMatchObject({
      code: 'unknown',
    });
  });

  it('un fallo de la consulta sale como AppError, sin el mensaje del servidor', async () => {
    reply = { data: null, error: { code: '08006', message: 'detalle interno del servidor' } };

    const failure = await workoutSessionsRepository.read('cli-1', 'log-1').catch((e: unknown) => e);

    expect(failure).toBeInstanceOf(AppError);
    expect(String(failure)).not.toContain('detalle interno');
  });
});

describe('workoutSessionsRepository.openFor', () => {
  it('pide el entreno EN CURSO de ese día de la rutina y ese día, el más reciente', async () => {
    reply = { data: [], error: null };

    await workoutSessionsRepository.openFor('cli-1', 'day-1', '2026-12-09');

    expect(from).toHaveBeenCalledWith('workout_logs');
    expect(select).toHaveBeenCalledWith('id');
    expect(eq.mock.calls).toEqual([
      ['client_id', 'cli-1'],
      ['plan_day_id', 'day-1'],
      ['local_date', '2026-12-09'],
      ['status', 'in_progress'],
    ]);
    expect(order).toHaveBeenCalledWith('created_at', { ascending: false });
    expect(limit).toHaveBeenCalledWith(1);
  });

  it('devuelve su id, o null si no hay ninguno', async () => {
    reply = { data: [{ id: 'log-9' }], error: null };
    await expect(workoutSessionsRepository.openFor('cli-1', 'day-1', '2026-12-09')).resolves.toBe(
      'log-9',
    );

    reply = { data: [], error: null };
    await expect(
      workoutSessionsRepository.openFor('cli-1', 'day-1', '2026-12-09'),
    ).resolves.toBeNull();
  });

  it('una forma inesperada de respuesta es un fallo desconocido', async () => {
    reply = { data: [{ otra: 1 }], error: null };

    await expect(
      workoutSessionsRepository.openFor('cli-1', 'day-1', '2026-12-09'),
    ).rejects.toMatchObject({ code: 'unknown' });
  });
});

/** Un fallo al guardar en el dispositivo sale tal cual (`local_storage`), sin esconderlo ni tocar la base. */
async function expectLocalFailure(run: () => Promise<void>): Promise<void> {
  mockEnqueue.mockRejectedValueOnce(new AppError('local_storage'));
  await expect(run()).rejects.toMatchObject({ code: 'local_storage' });
  expect(from).not.toHaveBeenCalled();
}

describe('workoutSessionsRepository.start', () => {
  it('encola el alta del entreno con el estado completo: en curso, sin hora de fin y SIN plan (lo saca la RPC del día)', async () => {
    await workoutSessionsRepository.start(START);

    expect(mockEnqueue).toHaveBeenCalledTimes(1);
    expect(mockEnqueue).toHaveBeenCalledWith('cli-1', {
      entity: 'workout',
      op: 'upsert',
      payload: {
        id: START.id,
        plan_day_id: 'day-1',
        local_date: '2026-12-09',
        status: 'in_progress',
        started_at: '2026-12-09T09:30:00.000Z',
        finished_at: null,
        client_updated_at: '2026-12-09T09:30:00.000Z',
      },
    });
  });

  it('no toca la base: el envío es de la cola', async () => {
    await workoutSessionsRepository.start(START);
    expect(from).not.toHaveBeenCalled();
  });

  it('si no se pudo guardar en el dispositivo lanza local_storage', async () => {
    await expectLocalFailure(() => workoutSessionsRepository.start(START));
  });
});

describe('workoutSessionsRepository.saveSet', () => {
  it('encola la serie con su estado completo y SIN plan ni nombre de ejercicio (los copia el trigger)', async () => {
    await workoutSessionsRepository.saveSet(SAVE);

    expect(mockEnqueue).toHaveBeenCalledTimes(1);
    expect(mockEnqueue).toHaveBeenCalledWith('cli-1', {
      entity: 'workout_set',
      op: 'upsert',
      payload: {
        id: SAVE.id,
        workout_log_id: 'log-1',
        routine_exercise_id: 'e1',
        set_index: 2,
        reps: 8,
        weight_kg: 72.5,
        rpe: 7.5,
        client_updated_at: '2026-12-09T09:35:00.000Z',
      },
    });
  });

  it('manda la carga y el RPE vacíos como null', async () => {
    await workoutSessionsRepository.saveSet({ ...SAVE, weightKg: null, rpe: null });
    expect(mockEnqueue.mock.calls[0]?.[1]).toMatchObject({
      payload: { weight_kg: null, rpe: null },
    });
  });

  it('no toca la base, y ya no hay conflict entre dispositivos (la RPC es por clave natural)', async () => {
    await workoutSessionsRepository.saveSet(SAVE);
    expect(from).not.toHaveBeenCalled();
  });

  it('si no se pudo guardar en el dispositivo lanza local_storage', async () => {
    await expectLocalFailure(() => workoutSessionsRepository.saveSet(SAVE));
  });
});

describe('workoutSessionsRepository.removeSet', () => {
  const REMOVE: RemoveSetInput = {
    clientId: 'cli-1',
    workoutLogId: 'log-1',
    routineExerciseId: 'e1',
    setIndex: 2,
    clientUpdatedAt: '2026-12-09T09:40:00.000Z',
  };

  it('encola el borrado de la serie por su clave natural (entreno, ejercicio y número), sin id', async () => {
    await workoutSessionsRepository.removeSet(REMOVE);

    expect(mockEnqueue).toHaveBeenCalledTimes(1);
    expect(mockEnqueue).toHaveBeenCalledWith('cli-1', {
      entity: 'workout_set',
      op: 'delete',
      payload: {
        workout_log_id: 'log-1',
        routine_exercise_id: 'e1',
        set_index: 2,
        client_updated_at: '2026-12-09T09:40:00.000Z',
      },
    });
    expect(from).not.toHaveBeenCalled();
  });

  it('si no se pudo guardar en el dispositivo lanza local_storage', async () => {
    await expectLocalFailure(() => workoutSessionsRepository.removeSet(REMOVE));
  });
});

describe('workoutSessionsRepository.finish', () => {
  it('encola el estado COMPLETO del entreno ya terminado: mismo día y mismo inicio, con la hora de fin', async () => {
    await workoutSessionsRepository.finish(FINISH);

    expect(mockEnqueue).toHaveBeenCalledTimes(1);
    expect(mockEnqueue).toHaveBeenCalledWith('cli-1', {
      entity: 'workout',
      op: 'upsert',
      payload: {
        id: 'log-1',
        plan_day_id: 'day-1',
        local_date: '2026-12-09',
        status: 'completed',
        started_at: '2026-12-09T09:30:00.000Z',
        finished_at: '2026-12-09T10:15:00.000Z',
        client_updated_at: '2026-12-09T10:15:02.000Z',
      },
    });
  });

  it('un entreno sin hora de inicio (no debería ocurrir) llega con started_at nulo, no inventado', async () => {
    await workoutSessionsRepository.finish({ ...FINISH, startedAt: null });
    expect(mockEnqueue.mock.calls[0]?.[1]).toMatchObject({ payload: { started_at: null } });
  });

  it('no toca la base: ya no hay UPDATE directo ni not_found', async () => {
    await workoutSessionsRepository.finish(FINISH);
    expect(from).not.toHaveBeenCalled();
  });

  it('si no se pudo guardar en el dispositivo lanza local_storage', async () => {
    await expectLocalFailure(() => workoutSessionsRepository.finish(FINISH));
  });
});

describe('workoutSessionsRepository.discard', () => {
  const DISCARD: DiscardSessionInput = {
    id: 'log-1',
    clientId: 'cli-1',
    clientUpdatedAt: '2026-12-09T09:45:00.000Z',
  };

  it('encola el borrado del entreno por su id (va detrás de lo que tenga pendiente por su clave de orden)', async () => {
    await workoutSessionsRepository.discard(DISCARD);

    expect(mockEnqueue).toHaveBeenCalledTimes(1);
    expect(mockEnqueue).toHaveBeenCalledWith('cli-1', {
      entity: 'workout',
      op: 'delete',
      payload: { id: 'log-1', client_updated_at: '2026-12-09T09:45:00.000Z' },
    });
    expect(from).not.toHaveBeenCalled();
  });

  it('si no se pudo guardar en el dispositivo lanza local_storage', async () => {
    await expectLocalFailure(() => workoutSessionsRepository.discard(DISCARD));
  });
});

describe('workoutSessionsRepository.recentCompleted', () => {
  const PAST_ROW = {
    id: 'old-1',
    local_date: '2026-12-07',
    workout_set_logs: [
      { routine_exercise_id: 'e1', set_index: 1, reps: 8, weight_kg: 60 },
      { routine_exercise_id: 'e2', set_index: 1, reps: 12, weight_kg: null },
    ],
  };

  it('pide los últimos entrenos TERMINADOS de ese día de la rutina, del más reciente al más antiguo, con un tope', async () => {
    reply = { data: [], error: null };

    await workoutSessionsRepository.recentCompleted('cli-1', 'day-1');

    expect(from).toHaveBeenCalledWith('workout_logs');
    expect(select).toHaveBeenCalledWith(
      'id, local_date, workout_set_logs(routine_exercise_id, set_index, reps, weight_kg)',
    );
    expect(eq.mock.calls).toEqual([
      ['client_id', 'cli-1'],
      ['plan_day_id', 'day-1'],
      ['status', 'completed'],
    ]);
    expect(order.mock.calls).toEqual([
      ['local_date', { ascending: false }],
      ['finished_at', { ascending: false }],
    ]);
    expect(limit).toHaveBeenCalledWith(RECENT_WORKOUTS_LIMIT);
  });

  it('mira cinco entrenos como mucho', () => {
    expect(RECENT_WORKOUTS_LIMIT).toBe(5);
  });

  it('los traduce a entrenos con sus series, sin RPE ni ids de serie', async () => {
    reply = { data: [PAST_ROW], error: null };

    await expect(workoutSessionsRepository.recentCompleted('cli-1', 'day-1')).resolves.toEqual([
      {
        id: 'old-1',
        localDate: '2026-12-07',
        sets: [
          { routineExerciseId: 'e1', setIndex: 1, reps: 8, weightKg: 60 },
          { routineExerciseId: 'e2', setIndex: 1, reps: 12, weightKg: null },
        ],
      },
    ]);
  });

  it('sin entrenos anteriores devuelve una lista vacía', async () => {
    reply = { data: [], error: null };

    await expect(workoutSessionsRepository.recentCompleted('cli-1', 'day-1')).resolves.toEqual([]);
  });

  it('una fecha que no es «aaaa-mm-dd» es un fallo desconocido', async () => {
    reply = { data: [{ ...PAST_ROW, local_date: '7/12/2026' }], error: null };

    await expect(workoutSessionsRepository.recentCompleted('cli-1', 'day-1')).rejects.toMatchObject(
      { code: 'unknown' },
    );
  });

  it('un entreno sin la lista de series es un fallo desconocido (no un entreno vacío)', async () => {
    reply = { data: [{ id: 'old-1', local_date: '2026-12-07' }], error: null };

    await expect(workoutSessionsRepository.recentCompleted('cli-1', 'day-1')).rejects.toMatchObject(
      { code: 'unknown' },
    );
  });

  it('un fallo de la consulta sale como AppError', async () => {
    reply = { data: null, error: { code: '08006', message: 'red' } };

    await expect(
      workoutSessionsRepository.recentCompleted('cli-1', 'day-1'),
    ).rejects.toBeInstanceOf(AppError);
  });
});

describe('workoutSessionsRepository.history', () => {
  const HISTORY_ROW = {
    id: 'log-9',
    plan_day_id: 'day-2',
    local_date: '2026-12-08',
    started_at: '2026-12-08T09:00:00.000Z',
    finished_at: '2026-12-08T09:50:00.000Z',
    workout_set_logs: [{ id: 's1' }, { id: 's2' }, { id: 's3' }],
  };

  it('pide los entrenos TERMINADOS de ese cliente, del más reciente al más antiguo, con un tope', async () => {
    reply = { data: [], error: null };

    await workoutSessionsRepository.history('cli-1');

    expect(from).toHaveBeenCalledTimes(1);
    expect(from).toHaveBeenCalledWith('workout_logs');
    // Solo los ids de las series: no se traen sus datos para contarlas.
    expect(select).toHaveBeenCalledWith(
      'id, plan_day_id, local_date, started_at, finished_at, workout_set_logs(id)',
    );
    // El cliente va de forma explícita: la RLS deja leer también al profesional vinculado.
    expect(eq.mock.calls).toEqual([
      ['client_id', 'cli-1'],
      ['status', 'completed'],
    ]);
    expect(order.mock.calls).toEqual([
      ['local_date', { ascending: false }],
      ['finished_at', { ascending: false }],
    ]);
    expect(limit).toHaveBeenCalledWith(WORKOUT_HISTORY_LIMIT);
  });

  it('traduce cada entreno a una fila con cuántas series tiene', async () => {
    reply = { data: [HISTORY_ROW], error: null };

    await expect(workoutSessionsRepository.history('cli-1')).resolves.toEqual([
      {
        id: 'log-9',
        planDayId: 'day-2',
        localDate: '2026-12-08',
        startedAt: '2026-12-08T09:00:00.000Z',
        finishedAt: '2026-12-08T09:50:00.000Z',
        setCount: 3,
      },
    ]);
  });

  it('un entreno sin series tiene cero y las horas pueden faltar', async () => {
    reply = {
      data: [{ ...HISTORY_ROW, started_at: null, finished_at: null, workout_set_logs: [] }],
      error: null,
    };

    await expect(workoutSessionsRepository.history('cli-1')).resolves.toMatchObject([
      { startedAt: null, finishedAt: null, setCount: 0 },
    ]);
  });

  it('sin entrenos terminados devuelve una lista vacía', async () => {
    reply = { data: [], error: null };

    await expect(workoutSessionsRepository.history('cli-1')).resolves.toEqual([]);
  });

  it('una fecha que no es «aaaa-mm-dd» es un fallo desconocido', async () => {
    reply = { data: [{ ...HISTORY_ROW, local_date: '8/12/2026' }], error: null };

    await expect(workoutSessionsRepository.history('cli-1')).rejects.toMatchObject({
      code: 'unknown',
    });
  });

  it('un entreno sin la lista de series es un fallo desconocido (no un entreno vacío)', async () => {
    const { workout_set_logs: _omitted, ...withoutSets } = HISTORY_ROW;
    reply = { data: [withoutSets], error: null };

    await expect(workoutSessionsRepository.history('cli-1')).rejects.toMatchObject({
      code: 'unknown',
    });
  });

  it('un fallo de la consulta sale como AppError', async () => {
    reply = { data: null, error: { code: '08006', message: 'red' } };

    await expect(workoutSessionsRepository.history('cli-1')).rejects.toBeInstanceOf(AppError);
  });
});

describe('workoutSessionsRepository.completedDays', () => {
  it('pide solo el día de los entrenos TERMINADOS de ese cliente entre los dos días (incluidos)', async () => {
    reply = { data: [], error: null };

    await workoutSessionsRepository.completedDays('cli-1', '2026-12-01', '2026-12-08');

    expect(from).toHaveBeenCalledTimes(1);
    expect(from).toHaveBeenCalledWith('workout_logs');
    expect(select).toHaveBeenCalledWith('local_date');
    // La RLS deja leer también al profesional vinculado: hay que pedir los del propio cliente.
    expect(eq.mock.calls).toEqual([
      ['client_id', 'cli-1'],
      ['status', 'completed'],
    ]);
    expect(gte).toHaveBeenCalledWith('local_date', '2026-12-01');
    expect(lte).toHaveBeenCalledWith('local_date', '2026-12-08');
  });

  it('devuelve un día por entreno, sin quitar los repetidos', async () => {
    reply = {
      data: [
        { local_date: '2026-12-02' },
        { local_date: '2026-12-02' },
        { local_date: '2026-12-05' },
      ],
      error: null,
    };

    await expect(
      workoutSessionsRepository.completedDays('cli-1', '2026-12-01', '2026-12-08'),
    ).resolves.toEqual(['2026-12-02', '2026-12-02', '2026-12-05']);
  });

  it('sin entrenos devuelve una lista vacía', async () => {
    reply = { data: [], error: null };

    await expect(
      workoutSessionsRepository.completedDays('cli-1', '2026-12-01', '2026-12-08'),
    ).resolves.toEqual([]);
  });

  it('una fecha que no es «aaaa-mm-dd» o que falta es un fallo desconocido', async () => {
    for (const row of [{ local_date: '2/12/2026' }, {}]) {
      reply = { data: [row], error: null };

      await expect(
        workoutSessionsRepository.completedDays('cli-1', '2026-12-01', '2026-12-08'),
      ).rejects.toMatchObject({ code: 'unknown' });
    }
  });

  it('un fallo de la consulta sale como AppError', async () => {
    reply = { data: null, error: { code: '08006', message: 'red' } };

    await expect(
      workoutSessionsRepository.completedDays('cli-1', '2026-12-01', '2026-12-08'),
    ).rejects.toBeInstanceOf(AppError);
  });
});
