import { AppError } from '@/core/errors';

import { entityKeyOf, parseSyncWrite, toNewEntry, type SyncWrite } from '../sync-writes';

const MEAL = '0193c3a4-0000-7000-8000-000000000001';
const OTHER_MEAL = '0193c3a4-0000-7000-8000-000000000002';
const RECORD = '0193c3a4-0000-7000-8000-000000000003';
const ROW = '0193c3a4-0000-7000-8000-000000000004';
const DAY = '2026-12-09';
const AT = '2026-12-09T10:11:12.123Z';

const upsert = (overrides: Record<string, unknown> = {}): SyncWrite =>
  ({
    entity: 'meal_completion',
    op: 'upsert',
    payload: {
      id: RECORD,
      meal_id: MEAL,
      local_date: DAY,
      status: 'done',
      client_updated_at: AT,
      ...overrides,
    },
  }) as SyncWrite;

const measure = (overrides: Record<string, unknown> = {}): SyncWrite =>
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

const remove = (overrides: Record<string, unknown> = {}): SyncWrite =>
  ({
    entity: 'meal_completion',
    op: 'delete',
    payload: { meal_id: MEAL, local_date: DAY, client_updated_at: AT, ...overrides },
  }) as SyncWrite;

function codeOf(run: () => unknown): string | undefined {
  try {
    run();
  } catch (error) {
    return error instanceof AppError ? error.code : 'not-an-app-error';
  }
  return undefined;
}

describe('toNewEntry', () => {
  it('da la fila de la cola: entidad, operación, clave de orden y el payload en JSON', () => {
    const entry = toNewEntry('user-1', upsert(), ROW);
    expect(entry).toEqual({
      id: ROW,
      userId: 'user-1',
      entity: 'meal_completion',
      entityKey: `meal_completion:${MEAL}:${DAY}`,
      op: 'upsert',
      payload: JSON.stringify({
        id: RECORD,
        meal_id: MEAL,
        local_date: DAY,
        status: 'done',
        client_updated_at: AT,
      }),
    });
  });

  it('marcar y desmarcar la misma comida y día comparten clave (van en orden); otra comida u otro día, no', () => {
    const key = (write: SyncWrite): string => toNewEntry('user-1', write, ROW).entityKey;
    expect(key(remove())).toBe(key(upsert()));
    expect(key(upsert({ meal_id: OTHER_MEAL }))).not.toBe(key(upsert()));
    expect(key(upsert({ local_date: '2026-12-10' }))).not.toBe(key(upsert()));
    expect(entityKeyOf(upsert())).toBe(`meal_completion:${MEAL}:${DAY}`);
  });

  it('quita lo que el contrato no conoce: solo viaja el estado de la fila', () => {
    const entry = toNewEntry('user-1', upsert({ plan_id: 'no-viaja', client_id: 'tampoco' }), ROW);
    expect(JSON.parse(entry.payload)).not.toHaveProperty('plan_id');
    expect(JSON.parse(entry.payload)).not.toHaveProperty('client_id');
  });

  it.each([
    ['un id que no es un UUID', upsert({ id: 'x' })],
    ['un estado desconocido', upsert({ status: 'a_medias' })],
    ['una fecha inexistente', upsert({ local_date: '2026-02-30' })],
    ['una hora sin zona', upsert({ client_updated_at: '2026-12-09T10:11:12' })],
    ['un borrado sin hora', remove({ client_updated_at: undefined })],
  ])('lanza validation con %s, sin repetir el contenido', (_caso, write) => {
    expect(codeOf(() => toNewEntry('user-1', write, ROW))).toBe('validation');
  });
});

describe('parseSyncWrite', () => {
  const rowOf = (write: SyncWrite) => {
    const { entity, op, payload } = toNewEntry('user-1', write, ROW);
    return { entity, op, payload };
  };

  it('devuelve lo que se encoló (ida y vuelta)', () => {
    expect(parseSyncWrite(rowOf(upsert()))).toEqual(upsert());
    expect(parseSyncWrite(rowOf(remove()))).toEqual(remove());
  });

  it.each([
    ['una entidad que no se conoce', { entity: 'weight', op: 'upsert', payload: '{}' }],
    ['una operación que no se conoce', { entity: 'meal_completion', op: 'merge', payload: '{}' }],
    [
      'una operación que no se conoce con la carga válida de un borrado',
      { ...rowOf(remove()), op: 'merge' },
    ],
    ['un JSON que no se lee', { entity: 'meal_completion', op: 'upsert', payload: '{no' }],
    [
      'un payload que no cumple el contrato',
      { entity: 'meal_completion', op: 'upsert', payload: '{}' },
    ],
    [
      'un borrado con el payload de un alta',
      { ...rowOf(upsert()), op: 'delete', payload: JSON.stringify({ meal_id: 'no-uuid' }) },
    ],
  ])('lanza validation (rechazo definitivo) con %s', (_caso, row) => {
    expect(codeOf(() => parseSyncWrite(row))).toBe('validation');
  });

  it('el error no lleva el contenido de la fila (datos de salud)', () => {
    try {
      parseSyncWrite({ entity: 'meal_completion', op: 'upsert', payload: '{"secreto":"72,5 kg"}' });
      throw new Error('debía lanzar');
    } catch (error) {
      expect(JSON.stringify(error)).not.toContain('72,5');
      expect((error as Error).message).toBe('validation');
    }
  });
});

describe('medidas (el peso incluido)', () => {
  const rowOf = (write: SyncWrite) => {
    const { entity, op, payload } = toNewEntry('user-1', write, ROW);
    return { entity, op, payload };
  };

  it('da la fila de la cola con la clave natural: tipo y día', () => {
    expect(toNewEntry('user-1', measure(), ROW)).toEqual({
      id: ROW,
      userId: 'user-1',
      entity: 'measurement',
      entityKey: `measurement:weight:${DAY}`,
      op: 'upsert',
      payload: JSON.stringify({
        id: RECORD,
        type: 'weight',
        local_date: DAY,
        value: 72.5,
        client_updated_at: AT,
      }),
    });
  });

  it('corregir el mismo tipo y día comparte clave (van en orden); otro tipo u otro día, no; y no se cruza con una comida', () => {
    const key = (write: SyncWrite): string => toNewEntry('user-1', write, ROW).entityKey;
    expect(key(measure({ value: 73 }))).toBe(key(measure()));
    expect(key(measure({ type: 'waist' }))).not.toBe(key(measure()));
    expect(key(measure({ local_date: '2026-12-08' }))).not.toBe(key(measure()));
    expect(key(measure())).not.toBe(key(upsert()));
  });

  it('solo viaja lo del contrato (una clave de más no llega a la cola) y la nota solo si la hay', () => {
    const stored = JSON.parse(
      toNewEntry('user-1', measure({ client_id: 'no-viaja', note: 'x' }), ROW).payload,
    );
    expect(Object.keys(stored).sort()).toEqual(
      ['client_updated_at', 'id', 'local_date', 'note', 'type', 'value'].sort(),
    );
  });

  it.each([
    ['un valor que no es un número', { value: '72' }],
    ['un tipo que no existe', { type: 'calf' }],
    ['un día mal escrito', { local_date: '9/12/2026' }],
    ['un id que no es un UUID', { id: 'no-uuid' }],
    ['una nota de más de 200 caracteres', { note: 'x'.repeat(201) }],
  ])('lanza validation con %s', (_caso, overrides) => {
    expect(codeOf(() => toNewEntry('user-1', measure(overrides), ROW))).toBe('validation');
  });

  it('devuelve lo que se encoló (ida y vuelta), y un borrado de medida no existe (rechazo definitivo)', () => {
    expect(parseSyncWrite(rowOf(measure()))).toEqual(measure());
    expect(codeOf(() => parseSyncWrite({ ...rowOf(measure()), op: 'delete' }))).toBe('validation');
    // El payload de una comida no vale como medida, ni al revés.
    expect(codeOf(() => parseSyncWrite({ ...rowOf(upsert()), entity: 'measurement' }))).toBe(
      'validation',
    );
    expect(codeOf(() => parseSyncWrite({ ...rowOf(measure()), entity: 'meal_completion' }))).toBe(
      'validation',
    );
  });
});

describe('entrenos y series', () => {
  const LOG = '0193c3a4-0000-7000-8000-000000000010';
  const OTHER_LOG = '0193c3a4-0000-7000-8000-000000000020';
  const PLAN_DAY = '0193c3a4-0000-7000-8000-000000000011';
  const EXERCISE = '0193c3a4-0000-7000-8000-000000000012';

  const workout = (overrides: Record<string, unknown> = {}): SyncWrite =>
    ({
      entity: 'workout',
      op: 'upsert',
      payload: {
        id: LOG,
        plan_day_id: PLAN_DAY,
        local_date: DAY,
        status: 'in_progress',
        started_at: AT,
        finished_at: null,
        client_updated_at: AT,
        ...overrides,
      },
    }) as SyncWrite;
  const discard = (overrides: Record<string, unknown> = {}): SyncWrite =>
    ({
      entity: 'workout',
      op: 'delete',
      payload: { id: LOG, client_updated_at: AT, ...overrides },
    }) as SyncWrite;
  const setOf = (overrides: Record<string, unknown> = {}): SyncWrite =>
    ({
      entity: 'workout_set',
      op: 'upsert',
      payload: {
        id: RECORD,
        workout_log_id: LOG,
        routine_exercise_id: EXERCISE,
        set_index: 1,
        reps: 8,
        weight_kg: 40,
        rpe: null,
        client_updated_at: AT,
        ...overrides,
      },
    }) as SyncWrite;
  const unset = (overrides: Record<string, unknown> = {}): SyncWrite =>
    ({
      entity: 'workout_set',
      op: 'delete',
      payload: {
        workout_log_id: LOG,
        routine_exercise_id: EXERCISE,
        set_index: 1,
        client_updated_at: AT,
        ...overrides,
      },
    }) as SyncWrite;

  const key = (write: SyncWrite): string => toNewEntry('user-1', write, ROW).entityKey;
  const rowOf = (write: SyncWrite) => {
    const { entity, op, payload } = toNewEntry('user-1', write, ROW);
    return { entity, op, payload };
  };

  it('el entreno, sus series, terminarlo y descartarlo comparten UNA clave: salen en orden', () => {
    const shared = `workout:${LOG}`;
    expect(key(workout())).toBe(shared);
    expect(key(workout({ status: 'completed', finished_at: AT }))).toBe(shared);
    expect(key(discard())).toBe(shared);
    expect(key(setOf())).toBe(shared);
    expect(key(setOf({ set_index: 2 }))).toBe(shared);
    expect(key(unset())).toBe(shared);
  });

  it('otro entreno tiene otra clave (no se esperan entre sí), y no se cruza con comidas ni medidas', () => {
    expect(key(workout({ id: OTHER_LOG }))).not.toBe(key(workout()));
    expect(key(setOf({ workout_log_id: OTHER_LOG }))).toBe(`workout:${OTHER_LOG}`);
    expect(key(workout())).not.toBe(key(upsert()));
    expect(key(workout())).not.toBe(key(measure()));
  });

  it('da la fila de la cola con su entidad y operación (workout / workout_set)', () => {
    expect(toNewEntry('user-1', workout(), ROW)).toMatchObject({
      entity: 'workout',
      op: 'upsert',
      entityKey: `workout:${LOG}`,
    });
    expect(toNewEntry('user-1', discard(), ROW)).toMatchObject({ entity: 'workout', op: 'delete' });
    expect(toNewEntry('user-1', setOf(), ROW)).toMatchObject({
      entity: 'workout_set',
      op: 'upsert',
    });
    expect(toNewEntry('user-1', unset(), ROW)).toMatchObject({
      entity: 'workout_set',
      op: 'delete',
    });
  });

  it('un entreno en curso lleva la hora de fin nula y uno terminado, la hora; las notas solo si las hay', () => {
    const inProgress = JSON.parse(toNewEntry('user-1', workout(), ROW).payload) as Record<
      string,
      unknown
    >;
    expect(inProgress.finished_at).toBeNull();
    expect(Object.keys(inProgress)).not.toContain('notes');
    const done = JSON.parse(
      toNewEntry('user-1', workout({ status: 'completed', finished_at: AT, notes: 'bien' }), ROW)
        .payload,
    ) as Record<string, unknown>;
    expect(done.finished_at).toBe(AT);
    expect(done.notes).toBe('bien');
  });

  it('solo viaja lo del contrato: una clave de más no llega a la cola', () => {
    const stored = JSON.parse(toNewEntry('user-1', setOf({ client_id: 'no-viaja' }), ROW).payload);
    expect(Object.keys(stored).sort()).toEqual(
      [
        'client_updated_at',
        'id',
        'reps',
        'routine_exercise_id',
        'rpe',
        'set_index',
        'weight_kg',
        'workout_log_id',
      ].sort(),
    );
  });

  it.each([
    ['un entreno con un estado que no existe', () => workout({ status: 'paused' })],
    ['un entreno con un id que no es un UUID', () => workout({ id: 'no-uuid' })],
    ['un entreno con el día mal escrito', () => workout({ local_date: '9/12/2026' })],
    ['un descarte sin hora', () => discard({ client_updated_at: undefined })],
    ['una serie con el número 0', () => setOf({ set_index: 0 })],
    ['una serie con el número 51', () => setOf({ set_index: 51 })],
    ['una serie con repeticiones decimales', () => setOf({ reps: 8.5 })],
    ['una serie con más de 500 repeticiones', () => setOf({ reps: 501 })],
    ['una serie con carga negativa', () => setOf({ weight_kg: -1 })],
    ['una serie con RPE de 11', () => setOf({ rpe: 11 })],
    ['una serie sin entreno', () => setOf({ workout_log_id: 'no-uuid' })],
    ['quitar una serie sin su número', () => unset({ set_index: undefined })],
  ])('lanza validation con %s', (_caso, build) => {
    expect(codeOf(() => toNewEntry('user-1', build(), ROW))).toBe('validation');
  });

  it('una serie sin carga (peso corporal) y un RPE con decimales valen', () => {
    expect(codeOf(() => toNewEntry('user-1', setOf({ weight_kg: null, rpe: 7.5 }), ROW))).toBe(
      undefined,
    );
  });

  it('devuelve lo que se encoló (ida y vuelta) para las cuatro operaciones', () => {
    for (const write of [workout(), discard(), setOf(), unset()]) {
      expect(parseSyncWrite(rowOf(write))).toEqual(write);
    }
  });

  it('la entidad y la operación tienen que casar con su payload (rechazo definitivo si no)', () => {
    expect(codeOf(() => parseSyncWrite({ ...rowOf(workout()), op: 'remove' }))).toBe('validation');
    expect(codeOf(() => parseSyncWrite({ ...rowOf(setOf()), op: 'remove' }))).toBe('validation');
    // Un descarte (solo id y hora) no vale como alta de entreno, ni una serie como un entreno, ni al revés.
    expect(codeOf(() => parseSyncWrite({ ...rowOf(discard()), op: 'upsert' }))).toBe('validation');
    expect(codeOf(() => parseSyncWrite({ ...rowOf(setOf()), entity: 'workout' }))).toBe(
      'validation',
    );
    expect(codeOf(() => parseSyncWrite({ ...rowOf(workout()), entity: 'workout_set' }))).toBe(
      'validation',
    );
    expect(codeOf(() => parseSyncWrite({ ...rowOf(unset()), op: 'upsert' }))).toBe('validation');
    expect(codeOf(() => parseSyncWrite({ ...rowOf(measure()), entity: 'workout' }))).toBe(
      'validation',
    );
  });
});

describe('envío de un check-in (T7.9)', () => {
  const CHECKIN = '0193c3a4-0000-7000-8000-000000000010';
  const OTHER_CHECKIN = '0193c3a4-0000-7000-8000-000000000011';
  const QUESTION = '0193c3a4-0000-7000-8000-000000000012';
  const OTHER_QUESTION = '0193c3a4-0000-7000-8000-000000000013';

  const submit = (overrides: Record<string, unknown> = {}): SyncWrite =>
    ({
      entity: 'checkin',
      op: 'submit',
      payload: {
        checkin_id: CHECKIN,
        answers: [
          { question_id: QUESTION, value: 8 },
          { question_id: OTHER_QUESTION, value: ['A', 'B'] },
        ],
        submitted_at: AT,
        ...overrides,
      },
    }) as SyncWrite;

  const rowOf = (write: SyncWrite) => {
    const { entity, op, payload } = toNewEntry('user-1', write, ROW);
    return { entity, op, payload };
  };

  it('la clave de orden es la del check-in: dos envíos del mismo salen en orden', () => {
    expect(entityKeyOf(submit())).toBe(`checkin:${CHECKIN}`);
    expect(toNewEntry('user-1', submit(), ROW).entityKey).toBe(`checkin:${CHECKIN}`);
    expect(entityKeyOf(submit({ answers: [] }))).toBe(entityKeyOf(submit()));
  });

  it('otro check-in tiene otra clave (no se esperan entre sí), y no se cruza con otras entidades', () => {
    expect(entityKeyOf(submit({ checkin_id: OTHER_CHECKIN }))).not.toBe(entityKeyOf(submit()));
    expect(entityKeyOf(submit())).not.toBe(entityKeyOf(upsert()));
    expect(entityKeyOf(submit())).not.toBe(entityKeyOf(measure()));
  });

  it('da la fila de la cola con su entidad y operación', () => {
    expect(toNewEntry('user-1', submit(), ROW)).toMatchObject({
      id: ROW,
      entity: 'checkin',
      op: 'submit',
      entityKey: `checkin:${CHECKIN}`,
    });
  });

  it('devuelve lo que se encoló (ida y vuelta), con y sin hora de envío', () => {
    expect(parseSyncWrite(rowOf(submit()))).toEqual(submit());
    const sinHora = submit({ submitted_at: undefined });
    expect(parseSyncWrite(rowOf(sinHora))).toEqual(sinHora);
  });

  it('un check-in sin respuestas vale (todas eran opcionales)', () => {
    expect(codeOf(() => toNewEntry('user-1', submit({ answers: [] }), ROW))).toBeUndefined();
  });

  it('cada tipo de respuesta viaja tal cual: número, sí/no, texto y lista', () => {
    const answers = [
      { question_id: QUESTION, value: 7 },
      { question_id: QUESTION, value: true },
      { question_id: QUESTION, value: 'Todo bien' },
      { question_id: QUESTION, value: ['A', 'C'] },
    ];
    const stored = JSON.parse(toNewEntry('user-1', submit({ answers }), ROW).payload) as {
      answers: unknown;
    };
    expect(stored.answers).toEqual(answers);
  });

  it('solo viaja lo del contrato: una clave de más no llega a la cola', () => {
    const stored = JSON.parse(
      toNewEntry('user-1', submit({ client_id: 'no-viaja' }), ROW).payload,
    ) as Record<string, unknown>;
    expect(Object.keys(stored).sort()).toEqual(['answers', 'checkin_id', 'submitted_at']);
  });

  it.each([
    ['un check-in sin id válido', () => submit({ checkin_id: 'no-uuid' })],
    ['un check-in sin id', () => submit({ checkin_id: undefined })],
    ['respuestas que no son una lista', () => submit({ answers: 'ocho' })],
    ['sin lista de respuestas', () => submit({ answers: undefined })],
    [
      'una respuesta sin pregunta válida',
      () => submit({ answers: [{ question_id: 'no', value: 1 }] }),
    ],
    [
      'una respuesta con un valor de otra forma',
      () => submit({ answers: [{ question_id: QUESTION, value: { a: 1 } }] }),
    ],
    [
      'más de 100 respuestas',
      () =>
        submit({
          answers: Array.from({ length: 101 }, () => ({ question_id: QUESTION, value: 1 })),
        }),
    ],
    ['una hora de envío que no es una hora', () => submit({ submitted_at: 'ayer' })],
  ])('lanza validation con %s', (_caso, build) => {
    expect(codeOf(() => toNewEntry('user-1', build(), ROW))).toBe('validation');
  });

  it('la entidad y la operación tienen que casar con su payload (rechazo definitivo si no)', () => {
    expect(codeOf(() => parseSyncWrite({ ...rowOf(submit()), op: 'upsert' }))).toBe('validation');
    expect(codeOf(() => parseSyncWrite({ ...rowOf(submit()), op: 'delete' }))).toBe('validation');
    expect(codeOf(() => parseSyncWrite({ ...rowOf(submit()), entity: 'measurement' }))).toBe(
      'validation',
    );
    expect(codeOf(() => parseSyncWrite({ ...rowOf(measure()), entity: 'checkin' }))).toBe(
      'validation',
    );
  });
});
