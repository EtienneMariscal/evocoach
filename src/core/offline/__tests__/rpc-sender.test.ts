import { AppError } from '@/core/errors';

import { createRpcSender, type RpcClient } from '../rpc-sender';
import type { SendContext } from '../sync-engine';
import { toNewEntry, type SyncWrite } from '../sync-writes';
import { entry as baseEntry } from '@/testing/outbox-fixtures';

const MEAL = '0193c3a4-0000-7000-8000-000000000001';
const RECORD = '0193c3a4-0000-7000-8000-000000000003';
const DAY = '2026-12-09';
const AT = '2026-12-09T10:11:12.123Z';

const ok = { data: null, error: null };

function setup(reply: unknown = ok) {
  const upsert = jest.fn((..._args: unknown[]) => Promise.resolve(reply as typeof ok));
  const remove = jest.fn((..._args: unknown[]) => Promise.resolve(reply as typeof ok));
  const measure = jest.fn((..._args: unknown[]) => Promise.resolve(reply as typeof ok));
  const workout = jest.fn((..._args: unknown[]) => Promise.resolve(reply as typeof ok));
  const sets = jest.fn((..._args: unknown[]) => Promise.resolve(reply as typeof ok));
  const removeSet = jest.fn((..._args: unknown[]) => Promise.resolve(reply as typeof ok));
  const removeWorkout = jest.fn((..._args: unknown[]) => Promise.resolve(reply as typeof ok));
  const checkin = jest.fn((..._args: unknown[]) => Promise.resolve(reply as typeof ok));
  const client: RpcClient = {
    upsert_meal_completion: upsert as RpcClient['upsert_meal_completion'],
    delete_meal_completion: remove as RpcClient['delete_meal_completion'],
    upsert_measurement: measure as RpcClient['upsert_measurement'],
    upsert_workout_log: workout as RpcClient['upsert_workout_log'],
    upsert_set_logs: sets as RpcClient['upsert_set_logs'],
    delete_set_log: removeSet as RpcClient['delete_set_log'],
    delete_workout_log: removeWorkout as RpcClient['delete_workout_log'],
    submit_checkin: checkin as RpcClient['submit_checkin'],
  };
  const context: SendContext = { signal: new AbortController().signal };
  return {
    send: createRpcSender(client),
    upsert,
    remove,
    measure,
    workout,
    sets,
    removeSet,
    removeWorkout,
    checkin,
    context,
  };
}

const rowOf = (write: SyncWrite) => ({
  ...baseEntry(),
  ...toNewEntry('user-1', write, '0193c3a4-0000-7000-8000-000000000004'),
});

const UPSERT: SyncWrite = {
  entity: 'meal_completion',
  op: 'upsert',
  payload: { id: RECORD, meal_id: MEAL, local_date: DAY, status: 'done', client_updated_at: AT },
};
const DELETE: SyncWrite = {
  entity: 'meal_completion',
  op: 'delete',
  payload: { meal_id: MEAL, local_date: DAY, client_updated_at: AT },
};

const MEASURE = (overrides: Record<string, unknown> = {}): SyncWrite =>
  ({
    entity: 'measurement',
    op: 'upsert',
    payload: {
      id: RECORD,
      type: 'weight',
      local_date: DAY,
      value: 72.5,
      client_updated_at: AT,
      ...overrides,
    },
  }) as SyncWrite;

const CHECKIN = '0193c3a4-0000-7000-8000-000000000020';
const QUESTION = '0193c3a4-0000-7000-8000-000000000021';
const SUBMIT_CHECKIN: SyncWrite = {
  entity: 'checkin',
  op: 'submit',
  payload: {
    checkin_id: CHECKIN,
    answers: [
      { question_id: QUESTION, value: 8 },
      { question_id: QUESTION, value: ['A', 'B'] },
    ],
    submitted_at: AT,
  },
};
const SUBMIT_CHECKIN_NO_TIME: SyncWrite = {
  entity: 'checkin',
  op: 'submit',
  payload: { checkin_id: CHECKIN, answers: [] },
};

const LOG = '0193c3a4-0000-7000-8000-000000000010';
const PLAN_DAY = '0193c3a4-0000-7000-8000-000000000011';
const EXERCISE = '0193c3a4-0000-7000-8000-000000000012';
const STARTED = '2026-12-09T09:00:00.000Z';
const FINISHED = '2026-12-09T09:50:00.000Z';

const WORKOUT = (overrides: Record<string, unknown> = {}): SyncWrite =>
  ({
    entity: 'workout',
    op: 'upsert',
    payload: {
      id: LOG,
      plan_day_id: PLAN_DAY,
      local_date: DAY,
      status: 'in_progress',
      started_at: STARTED,
      finished_at: null,
      client_updated_at: AT,
      ...overrides,
    },
  }) as SyncWrite;

const SET = (overrides: Record<string, unknown> = {}): SyncWrite =>
  ({
    entity: 'workout_set',
    op: 'upsert',
    payload: {
      id: RECORD,
      workout_log_id: LOG,
      routine_exercise_id: EXERCISE,
      set_index: 2,
      reps: 8,
      weight_kg: 40,
      rpe: null,
      client_updated_at: AT,
      ...overrides,
    },
  }) as SyncWrite;

const DELETE_SET: SyncWrite = {
  entity: 'workout_set',
  op: 'delete',
  payload: {
    workout_log_id: LOG,
    routine_exercise_id: EXERCISE,
    set_index: 2,
    client_updated_at: AT,
  },
};

const DELETE_WORKOUT: SyncWrite = {
  entity: 'workout',
  op: 'delete',
  payload: { id: LOG, client_updated_at: AT },
};

async function codeOfRejection(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    return error instanceof AppError ? error.code : `no es AppError: ${String(error)}`;
  }
  return 'no rechazó';
}

describe('createRpcSender', () => {
  it('un alta de comida llama a upsert_meal_completion con los argumentos del contrato y la señal', async () => {
    const { send, upsert, remove, context } = setup();
    await send(rowOf(UPSERT), context);
    expect(upsert).toHaveBeenCalledTimes(1);
    expect(upsert).toHaveBeenCalledWith(
      {
        p_id: RECORD,
        p_meal_id: MEAL,
        p_local_date: DAY,
        p_status: 'done',
        p_client_updated_at: AT,
      },
      context.signal,
    );
    // `toHaveBeenCalledWith` da por iguales dos señales distintas: la identidad se comprueba aparte.
    expect(upsert.mock.calls[0]?.[1]).toBe(context.signal);
    expect(remove).not.toHaveBeenCalled();
  });

  it('desmarcar llama a delete_meal_completion por clave natural, sin id', async () => {
    const { send, upsert, remove, context } = setup();
    await send(rowOf(DELETE), context);
    expect(remove).toHaveBeenCalledWith(
      { p_meal_id: MEAL, p_local_date: DAY, p_client_updated_at: AT },
      context.signal,
    );
    expect(remove.mock.calls[0]?.[1]).toBe(context.signal);
    expect(upsert).not.toHaveBeenCalled();
  });

  it('guardar el peso llama a upsert_measurement con el tipo y el valor, sin nota, y con la señal (y a nada más)', async () => {
    const { send, upsert, remove, measure, context } = setup();
    await send(rowOf(MEASURE()), context);
    expect(measure).toHaveBeenCalledTimes(1);
    expect(measure).toHaveBeenCalledWith(
      {
        p_id: RECORD,
        p_type: 'weight',
        p_local_date: DAY,
        p_value: 72.5,
        p_client_updated_at: AT,
      },
      context.signal,
    );
    expect(measure.mock.calls[0]?.[1]).toBe(context.signal);
    expect(Object.keys(measure.mock.calls[0]?.[0] as object)).not.toContain('p_note');
    expect(upsert).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
  });

  it('una medida con otro tipo manda ese tipo, y la nota solo si la hay', async () => {
    const { send, measure, context } = setup();
    await send(rowOf(MEASURE({ type: 'waist', value: 81, note: 'en ayunas' })), context);
    expect(measure).toHaveBeenCalledWith(
      {
        p_id: RECORD,
        p_type: 'waist',
        p_local_date: DAY,
        p_value: 81,
        p_client_updated_at: AT,
        p_note: 'en ayunas',
      },
      context.signal,
    );
  });

  it('un fallo de la RPC de medidas sale como AppError con su código (reintentable o definitivo)', async () => {
    const network = setup({ data: null, error: { code: 'PGRST301', message: 'jwt' } });
    expect(await codeOfRejection(network.send(rowOf(MEASURE()), network.context))).toBe('auth');
  });

  it('empezar un entreno llama a upsert_workout_log con el estado completo, horas nulas incluidas, y la señal', async () => {
    const { send, workout, sets, removeSet, removeWorkout, upsert, context } = setup();
    await send(rowOf(WORKOUT()), context);
    expect(workout).toHaveBeenCalledTimes(1);
    expect(workout).toHaveBeenCalledWith(
      {
        p_id: LOG,
        p_plan_day_id: PLAN_DAY,
        p_local_date: DAY,
        p_status: 'in_progress',
        p_started_at: STARTED,
        p_finished_at: null,
        p_client_updated_at: AT,
      },
      context.signal,
    );
    expect(workout.mock.calls[0]?.[1]).toBe(context.signal);
    expect(Object.keys(workout.mock.calls[0]?.[0] as object)).not.toContain('p_notes');
    for (const other of [sets, removeSet, removeWorkout, upsert]) {
      expect(other).not.toHaveBeenCalled();
    }
  });

  it('terminar un entreno manda la hora de fin y el estado completed, con las notas solo si las hay', async () => {
    const { send, workout, context } = setup();
    await send(
      rowOf(WORKOUT({ status: 'completed', finished_at: FINISHED, notes: 'buena sesión' })),
      context,
    );
    expect(workout).toHaveBeenCalledWith(
      {
        p_id: LOG,
        p_plan_day_id: PLAN_DAY,
        p_local_date: DAY,
        p_status: 'completed',
        p_started_at: STARTED,
        p_finished_at: FINISHED,
        p_client_updated_at: AT,
        p_notes: 'buena sesión',
      },
      context.signal,
    );
  });

  it('guardar una serie llama a upsert_set_logs con un lote de UNA serie con su estado completo', async () => {
    const { send, sets, workout, removeSet, context } = setup();
    await send(rowOf(SET()), context);
    expect(sets).toHaveBeenCalledTimes(1);
    expect(sets).toHaveBeenCalledWith(
      {
        p_sets: [
          {
            id: RECORD,
            workout_log_id: LOG,
            routine_exercise_id: EXERCISE,
            set_index: 2,
            reps: 8,
            weight_kg: 40,
            rpe: null,
            client_updated_at: AT,
          },
        ],
      },
      context.signal,
    );
    expect(sets.mock.calls[0]?.[1]).toBe(context.signal);
    expect(workout).not.toHaveBeenCalled();
    expect(removeSet).not.toHaveBeenCalled();
  });

  it('quitar una serie llama a delete_set_log por su clave natural, sin id', async () => {
    const { send, removeSet, sets, context } = setup();
    await send(rowOf(DELETE_SET), context);
    expect(removeSet).toHaveBeenCalledTimes(1);
    expect(removeSet).toHaveBeenCalledWith(
      {
        p_workout_log_id: LOG,
        p_routine_exercise_id: EXERCISE,
        p_set_index: 2,
        p_client_updated_at: AT,
      },
      context.signal,
    );
    expect(removeSet.mock.calls[0]?.[1]).toBe(context.signal);
    expect(sets).not.toHaveBeenCalled();
  });

  it('descartar un entreno borra ese entreno (no es una RPC) y no toca nada más', async () => {
    const { send, removeWorkout, workout, removeSet, context } = setup();
    await send(rowOf(DELETE_WORKOUT), context);
    expect(removeWorkout).toHaveBeenCalledTimes(1);
    expect(removeWorkout).toHaveBeenCalledWith({ p_id: LOG }, context.signal);
    expect(removeWorkout.mock.calls[0]?.[1]).toBe(context.signal);
    expect(workout).not.toHaveBeenCalled();
    expect(removeSet).not.toHaveBeenCalled();
  });

  it.each([
    ['plan_archived', 'plan_archived'],
    ['forbidden', 'forbidden'],
    ['conflict', 'conflict'],
    ['validation', 'validation'],
  ])(
    'el código %s de un entreno o una serie sale como el AppError de ese código',
    async (message, code) => {
      const { send, context } = setup({
        data: null,
        error: { code: 'P0001', message, details: null, hint: null },
      });
      expect(await codeOfRejection(send(rowOf(WORKOUT()), context))).toBe(code);
      expect(await codeOfRejection(send(rowOf(SET()), context))).toBe(code);
      expect(await codeOfRejection(send(rowOf(DELETE_SET), context))).toBe(code);
    },
  );

  it('un fallo del borrado de un entreno sale como AppError con su código', async () => {
    const { send, context } = setup({ data: null, error: { code: 'PGRST301', message: 'jwt' } });
    expect(await codeOfRejection(send(rowOf(DELETE_WORKOUT), context))).toBe('auth');
  });

  it('enviar un check-in llama a submit_checkin con las respuestas y la hora, y la señal (y a nada más)', async () => {
    const { send, checkin, upsert, sets, context } = setup();
    await send(rowOf(SUBMIT_CHECKIN), context);
    expect(checkin).toHaveBeenCalledTimes(1);
    expect(checkin).toHaveBeenCalledWith(
      {
        p_checkin_id: CHECKIN,
        p_answers: [
          { question_id: QUESTION, value: 8 },
          { question_id: QUESTION, value: ['A', 'B'] },
        ],
        p_submitted_at: AT,
      },
      context.signal,
    );
    expect(checkin.mock.calls[0]?.[1]).toBe(context.signal);
    expect(upsert).not.toHaveBeenCalled();
    expect(sets).not.toHaveBeenCalled();
  });

  it('un check-in sin hora de envío no manda p_submitted_at (el servidor pone la suya)', async () => {
    const { send, checkin, context } = setup();
    await send(rowOf(SUBMIT_CHECKIN_NO_TIME), context);
    expect(checkin).toHaveBeenCalledTimes(1);
    const args = checkin.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(Object.keys(args).sort()).toEqual(['p_answers', 'p_checkin_id']);
  });

  it('el código de la RPC de check-ins sale como AppError (already_submitted lo trata el motor como éxito)', async () => {
    const { send, context } = setup({
      data: null,
      error: { code: 'P0001', message: 'already_submitted', details: null, hint: null },
    });
    expect(await codeOfRejection(send(rowOf(SUBMIT_CHECKIN), context))).toBe('already_submitted');
  });

  it('un fallo del servidor al enviar un check-in no lleva sus respuestas', async () => {
    const { send, context } = setup({
      data: null,
      error: {
        code: '23514',
        message: 'checkin is incomplete',
        details: 'Failing answers (me duele la rodilla)',
        hint: null,
      },
    });
    try {
      await send(rowOf(SUBMIT_CHECKIN), context);
      throw new Error('debía rechazar');
    } catch (error) {
      expect(JSON.stringify(error)).not.toContain('rodilla');
    }
  });

  it('reenviar la misma fila manda EXACTAMENTE lo mismo (la RPC es idempotente)', async () => {
    const { send, upsert, context } = setup();
    const row = rowOf(UPSERT);
    await send(row, context);
    await send(row, context);
    expect(upsert.mock.calls[0]).toEqual(upsert.mock.calls[1]);
  });

  it.each([
    ['forbidden', 'forbidden'],
    ['plan_archived', 'plan_archived'],
    ['validation', 'validation'],
    ['conflict', 'conflict'],
  ])('el código %s de la RPC sale como el AppError de ese código', async (message, code) => {
    const { send, context } = setup({
      data: null,
      error: { code: 'P0001', message, details: null, hint: null },
    });
    expect(await codeOfRejection(send(rowOf(UPSERT), context))).toBe(code);
  });

  it('un fetch roto (sin red) sale como network, que el motor espera y reintenta', async () => {
    const upsert = jest.fn(() => Promise.reject(new TypeError('Network request failed')));
    const send = createRpcSender({
      upsert_meal_completion: upsert,
      delete_meal_completion: jest.fn(),
    } as unknown as RpcClient);
    expect(
      await codeOfRejection(send(rowOf(UPSERT), { signal: new AbortController().signal })),
    ).toBe('network');
  });

  it('una fila que no se entiende da validation y no llama a nada', async () => {
    const { send, upsert, remove, context } = setup();
    const row = { ...rowOf(UPSERT), entity: 'weight' };
    expect(await codeOfRejection(send(row, context))).toBe('validation');
    expect(await codeOfRejection(send({ ...rowOf(UPSERT), payload: '{}' }, context))).toBe(
      'validation',
    );
    expect(upsert).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
  });

  it('el error del servidor no lleva datos de la fila', async () => {
    const { send, context } = setup({
      data: null,
      error: {
        code: '23514',
        message: 'new row violates check constraint',
        details: 'Failing row contains (72,5 kg, nota)',
        hint: null,
      },
    });
    try {
      await send(rowOf(UPSERT), context);
      throw new Error('debía rechazar');
    } catch (error) {
      expect(JSON.stringify(error)).not.toContain('72,5');
      expect(JSON.stringify(error)).not.toContain('nota');
    }
  });
});
