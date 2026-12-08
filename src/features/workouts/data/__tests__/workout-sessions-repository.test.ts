import { AppError } from '@/core/errors';
import { getSupabase } from '@/core/supabase';

import {
  workoutSessionsRepository,
  type SaveSetInput,
  type StartSessionInput,
} from '../workout-sessions-repository';

jest.mock('@/core/supabase', () => ({ getSupabase: jest.fn() }));

const mockGetSupabase = jest.mocked(getSupabase);

type Reply = { data: unknown; error: { code?: string; message?: string } | null };

let reply: Reply;
let from: jest.Mock;
let select: jest.Mock;
let upsert: jest.Mock;
let remove: jest.Mock;
let eq: jest.Mock;
let order: jest.Mock;
let limit: jest.Mock;
let maybeSingle: jest.Mock;

const START: StartSessionInput = {
  id: '0193c3a4-7b5e-7a5e-8c3a-1d2e3f405162',
  clientId: 'cli-1',
  planId: 'plan-1',
  planDayId: 'day-1',
  localDate: '2026-12-09',
  startedAt: '2026-12-09T09:30:00.000Z',
  clientUpdatedAt: '2026-12-09T09:30:00.000Z',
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
  workout_set_logs: [SET_ROW],
};

beforeEach(() => {
  reply = { data: null, error: null };
  maybeSingle = jest.fn(() => Promise.resolve(reply));
  limit = jest.fn(() => Promise.resolve(reply));
  order = jest.fn(() => ({ limit }));
  eq = jest.fn(() => ({
    eq,
    order,
    maybeSingle,
    then: (resolve: (r: Reply) => unknown) => resolve(reply),
  }));
  select = jest.fn(() => ({ eq }));
  upsert = jest.fn(() => Promise.resolve(reply));
  remove = jest.fn(() => ({ eq }));
  from = jest.fn(() => ({ select, upsert, delete: remove }));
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
      'id, plan_day_id, local_date, status, workout_set_logs(id, routine_exercise_id, set_index, reps, weight_kg, rpe)',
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
      sets: [{ id: 's1', routineExerciseId: 'e1', setIndex: 1, reps: 8, weightKg: 72.5, rpe: 7.5 }],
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

describe('workoutSessionsRepository.start', () => {
  it('crea el entreno en curso con un upsert por id y solo las columnas que el cliente puede escribir', async () => {
    await workoutSessionsRepository.start(START);

    expect(from).toHaveBeenCalledWith('workout_logs');
    expect(upsert).toHaveBeenCalledTimes(1);
    expect(upsert).toHaveBeenCalledWith(
      {
        id: START.id,
        client_id: 'cli-1',
        plan_id: 'plan-1',
        plan_day_id: 'day-1',
        local_date: '2026-12-09',
        status: 'in_progress',
        started_at: START.startedAt,
        client_updated_at: START.clientUpdatedAt,
      },
      { onConflict: 'id' },
    );
  });

  it('un fallo sale como AppError', async () => {
    reply = { data: null, error: { code: '42501', message: 'row-level security' } };

    await expect(workoutSessionsRepository.start(START)).rejects.toBeInstanceOf(AppError);
  });
});

describe('workoutSessionsRepository.saveSet', () => {
  it('guarda la serie con un upsert por id, SIN plan ni nombre (los copia el trigger)', async () => {
    await workoutSessionsRepository.saveSet(SAVE);

    expect(from).toHaveBeenCalledWith('workout_set_logs');
    expect(upsert).toHaveBeenCalledTimes(1);
    expect(upsert).toHaveBeenCalledWith(
      {
        id: SAVE.id,
        workout_log_id: 'log-1',
        client_id: 'cli-1',
        routine_exercise_id: 'e1',
        set_index: 2,
        reps: 8,
        weight_kg: 72.5,
        rpe: 7.5,
        client_updated_at: SAVE.clientUpdatedAt,
      },
      { onConflict: 'id' },
    );
  });

  it('manda la carga y el RPE vacíos como null', async () => {
    await workoutSessionsRepository.saveSet({ ...SAVE, weightKg: null, rpe: null });

    expect(upsert.mock.calls[0]?.[0]).toMatchObject({ weight_kg: null, rpe: null });
  });

  it('otro dispositivo con la misma serie y otro id da conflict', async () => {
    reply = { data: null, error: { code: '23505', message: 'duplicate key' } };

    await expect(workoutSessionsRepository.saveSet(SAVE)).rejects.toMatchObject({
      code: 'conflict',
    });
  });
});

describe('workoutSessionsRepository.removeSet', () => {
  it('borra la serie por su id', async () => {
    await workoutSessionsRepository.removeSet('s1');

    expect(from).toHaveBeenCalledWith('workout_set_logs');
    expect(remove).toHaveBeenCalledTimes(1);
    expect(eq).toHaveBeenCalledWith('id', 's1');
  });

  it('un fallo sale como AppError', async () => {
    reply = { data: null, error: { code: '08006', message: 'red' } };

    await expect(workoutSessionsRepository.removeSet('s1')).rejects.toBeInstanceOf(AppError);
  });
});
