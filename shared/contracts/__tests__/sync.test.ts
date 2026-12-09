import {
  checkinAnswerSchema,
  clientSnapshotRangeSchema,
  clientSnapshotSchema,
  deleteMealCompletionSchema,
  deleteSetLogSchema,
  MAX_CHECKIN_ANSWERS,
  MAX_SET_LOG_BATCH,
  setLogSchema,
  submitCheckinSchema,
  upsertMealCompletionSchema,
  upsertMeasurementSchema,
  upsertSetLogsSchema,
  upsertWorkoutLogSchema,
} from '@contracts/sync';

// Una instantánea REAL: la que devolvió `get_client_snapshot` en la base local con el fixture de `030_sync_rpcs.test.sql` (una
// dieta y una rutina activas, marcas, entrenos con series, medidas y un check-in pendiente). Si la RPC cambia de forma, hay que
// volver a sacarla: así el esquema y el SQL no divergen sin que nada falle.
import snapshotSample from './fixtures/client-snapshot.json';

const ID = '0193c3a4-0000-7000-8000-000000000001';
const ID2 = '0193c3a4-0000-7000-8000-000000000002';
const AT = '2026-12-09T10:11:12.123456+00:00';
const DAY = '2026-12-09';

describe('contrato de la instantánea del cliente (get_client_snapshot)', () => {
  it('acepta la instantánea real de la base', () => {
    const parsed = clientSnapshotSchema.safeParse(snapshotSample);
    expect(parsed.success).toBe(true);
    if (!parsed.success) {
      return;
    }
    // Lo que el fixture de la prueba pgTAP montó: dieta y rutina, y nada de más.
    expect(parsed.data.plans.map((plan) => plan.kind)).toEqual(['diet', 'routine']);
    expect(parsed.data.plans[0]?.days[0]?.meals[0]?.items[0]?.food_name).toBe('Avena integral');
    expect(parsed.data.plans[1]?.days[0]?.exercises[0]?.exercise_name).toBe('Sentadilla con barra');
    expect(parsed.data.workouts.some((workout) => workout.sets.length > 0)).toBe(true);
    expect(parsed.data.checkin?.questions.length).toBe(6);
  });

  it('acepta una instantánea vacía (sin plan, sin registros y sin check-in)', () => {
    const empty = {
      generated_at: AT,
      from: '2026-12-02',
      to: '2026-12-16',
      plans: [],
      meal_completions: [],
      workouts: [],
      measurements: [],
      checkin: null,
    };
    expect(clientSnapshotSchema.safeParse(empty).success).toBe(true);
  });

  it('no es estricta: una clave nueva del servidor no rompe a la app', () => {
    expect(clientSnapshotSchema.safeParse({ ...snapshotSample, algo_nuevo: 1 }).success).toBe(true);
  });

  it.each([
    ['sin la lista de planes', { ...snapshotSample, plans: undefined }],
    [
      'con tres planes',
      { ...snapshotSample, plans: [...snapshotSample.plans, ...snapshotSample.plans] },
    ],
    ['con una fecha inexistente', { ...snapshotSample, from: '2026-02-30' }],
    ['con una hora sin zona', { ...snapshotSample, generated_at: '2026-12-09T10:11:12' }],
    ['con el check-in sin preguntas', { ...snapshotSample, checkin: { id: ID } }],
    [
      'con un tipo de medida desconocido',
      {
        ...snapshotSample,
        measurements: [{ ...snapshotSample.measurements[0], type: 'cuello' }],
      },
    ],
    [
      'con un id que no es un UUID',
      {
        ...snapshotSample,
        meal_completions: [{ ...snapshotSample.meal_completions[0], id: 'no-es-un-uuid' }],
      },
    ],
  ])('rechaza una instantánea %s', (_caso, body) => {
    expect(clientSnapshotSchema.safeParse(body).success).toBe(false);
  });
});

describe('contratos de lo que manda la cola', () => {
  const meal = { id: ID, meal_id: ID2, local_date: DAY, status: 'done', client_updated_at: AT };
  const workout = {
    id: ID,
    plan_day_id: ID2,
    local_date: DAY,
    status: 'completed',
    started_at: AT,
    finished_at: AT,
    client_updated_at: AT,
  };
  const set = {
    id: ID,
    workout_log_id: ID2,
    routine_exercise_id: ID2,
    set_index: 1,
    reps: 8,
    weight_kg: 80.5,
    rpe: 8,
    client_updated_at: AT,
  };
  const measurement = {
    id: ID,
    type: 'weight',
    local_date: DAY,
    value: 72.5,
    client_updated_at: AT,
  };

  it('acepta las llamadas válidas, con y sin los campos opcionales', () => {
    expect(upsertMealCompletionSchema.safeParse(meal).success).toBe(true);
    expect(
      deleteMealCompletionSchema.safeParse({ meal_id: ID, local_date: DAY, client_updated_at: AT })
        .success,
    ).toBe(true);
    expect(upsertWorkoutLogSchema.safeParse(workout).success).toBe(true);
    expect(upsertWorkoutLogSchema.safeParse({ ...workout, notes: 'bien' }).success).toBe(true);
    expect(
      upsertWorkoutLogSchema.safeParse({
        ...workout,
        status: 'skipped',
        started_at: null,
        finished_at: null,
      }).success,
    ).toBe(true);
    expect(setLogSchema.safeParse(set).success).toBe(true);
    expect(setLogSchema.safeParse({ ...set, weight_kg: null, rpe: null }).success).toBe(true);
    expect(upsertSetLogsSchema.safeParse([set]).success).toBe(true);
    expect(
      deleteSetLogSchema.safeParse({
        workout_log_id: ID,
        routine_exercise_id: ID2,
        set_index: 3,
        client_updated_at: AT,
      }).success,
    ).toBe(true);
    expect(upsertMeasurementSchema.safeParse(measurement).success).toBe(true);
    expect(
      upsertMeasurementSchema.safeParse({ ...measurement, note: 'tras entrenar' }).success,
    ).toBe(true);
  });

  it.each([
    ['una marca con un id que no es un UUID', upsertMealCompletionSchema, { ...meal, id: 'x' }],
    [
      'una marca con un estado desconocido',
      upsertMealCompletionSchema,
      { ...meal, status: 'a_medias' },
    ],
    [
      'una marca con una fecha inexistente',
      upsertMealCompletionSchema,
      { ...meal, local_date: '2026-02-30' },
    ],
    [
      'una marca con una hora sin zona',
      upsertMealCompletionSchema,
      { ...meal, client_updated_at: '2026-12-09T10:00:00' },
    ],
    ['una marca sin hora', upsertMealCompletionSchema, { ...meal, client_updated_at: undefined }],
    [
      'un entreno con una nota de 501 caracteres',
      upsertWorkoutLogSchema,
      { ...workout, notes: 'x'.repeat(501) },
    ],
    [
      'un entreno sin inicio (null no vale como «sin campo»)',
      upsertWorkoutLogSchema,
      { ...workout, started_at: undefined },
    ],
    ['una serie con el número 0', setLogSchema, { ...set, set_index: 0 }],
    ['una serie con repeticiones negativas', setLogSchema, { ...set, reps: -1 }],
    ['una serie con repeticiones decimales', setLogSchema, { ...set, reps: 8.5 }],
    ['una serie con RPE 11', setLogSchema, { ...set, rpe: 11 }],
    ['una serie con 1001 kg', setLogSchema, { ...set, weight_kg: 1001 }],
    [
      'un borrado de serie sin número',
      deleteSetLogSchema,
      { workout_log_id: ID, routine_exercise_id: ID2, client_updated_at: AT },
    ],
    [
      'una medida de un tipo desconocido',
      upsertMeasurementSchema,
      { ...measurement, type: 'cuello' },
    ],
    [
      'una medida con el valor como texto',
      upsertMeasurementSchema,
      { ...measurement, value: '72,5' },
    ],
  ])('rechaza %s', (_caso, schema, body) => {
    expect(schema.safeParse(body).success).toBe(false);
  });

  it(`un lote de series admite de 1 a ${MAX_SET_LOG_BATCH}`, () => {
    expect(upsertSetLogsSchema.safeParse([]).success).toBe(false);
    expect(
      upsertSetLogsSchema.safeParse(Array.from({ length: MAX_SET_LOG_BATCH }, () => set)).success,
    ).toBe(true);
    expect(
      upsertSetLogsSchema.safeParse(Array.from({ length: MAX_SET_LOG_BATCH + 1 }, () => set))
        .success,
    ).toBe(false);
  });

  it('una respuesta de check-in es un número, un booleano, un texto o una lista de textos', () => {
    for (const value of [7, 72.5, true, 'Bien', ['A', 'C']]) {
      expect(checkinAnswerSchema.safeParse({ question_id: ID, value }).success).toBe(true);
    }
    for (const value of [null, undefined, { a: 1 }, [1, 2]]) {
      expect(checkinAnswerSchema.safeParse({ question_id: ID, value }).success).toBe(false);
    }
  });

  it(`enviar un check-in admite hasta ${MAX_CHECKIN_ANSWERS} respuestas, con o sin hora`, () => {
    const answer = { question_id: ID, value: 7 };
    expect(submitCheckinSchema.safeParse({ checkin_id: ID, answers: [] }).success).toBe(true);
    expect(
      submitCheckinSchema.safeParse({ checkin_id: ID, answers: [answer], submitted_at: AT })
        .success,
    ).toBe(true);
    expect(
      submitCheckinSchema.safeParse({
        checkin_id: ID,
        answers: Array.from({ length: MAX_CHECKIN_ANSWERS + 1 }, () => answer),
      }).success,
    ).toBe(false);
    expect(
      submitCheckinSchema.safeParse({ checkin_id: ID, answers: [answer], submitted_at: 'ayer' })
        .success,
    ).toBe(false);
  });
});

describe('la ventana de la instantánea', () => {
  it('admite hasta 63 días (los dos extremos incluidos)', () => {
    expect(
      clientSnapshotRangeSchema.safeParse({ from: '2026-12-02', to: '2026-12-16' }).success,
    ).toBe(true);
    expect(
      clientSnapshotRangeSchema.safeParse({ from: '2026-12-09', to: '2026-12-09' }).success,
    ).toBe(true);
    expect(
      clientSnapshotRangeSchema.safeParse({ from: '2026-10-01', to: '2026-12-02' }).success,
    ).toBe(true);
  });

  it.each([
    ['al revés', { from: '2026-12-16', to: '2026-12-02' }],
    ['de 64 días', { from: '2026-10-01', to: '2026-12-03' }],
    ['sin un extremo', { from: '2026-12-02' }],
    ['con una fecha inexistente', { from: '2026-02-30', to: '2026-03-02' }],
  ])('rechaza una ventana %s', (_caso, body) => {
    expect(clientSnapshotRangeSchema.safeParse(body).success).toBe(false);
  });
});
