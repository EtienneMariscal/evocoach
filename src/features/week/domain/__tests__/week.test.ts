import { computeAdherence } from '@/features/adherence';

import {
  buildWeek,
  weekPeriods,
  type WeekDietPlan,
  type WeekInput,
  type WeekRoutinePlan,
  type WeekView,
} from '../week';

// El 7 de diciembre de 2026 es lunes: la semana de hoy (miércoles 9) va del 7 al 13.
const TODAY = '2026-12-09';

/** Dos días que rotan desde el lunes 30 de noviembre: A (2 comidas), B (1 comida), A, B… */
const DIET: WeekDietPlan = {
  startsOn: null,
  publishedOn: '2026-11-30',
  days: [
    { name: 'Día fuerte', weekdays: [], meals: [{ id: 'm1' }, { id: 'm2' }] },
    { name: null, weekdays: [], meals: [{ id: 'm3' }] },
  ],
};

const FIXED_ROUTINE: WeekRoutinePlan = {
  startsOn: null,
  publishedOn: '2026-11-30',
  days: [{ weekdays: [1, 3] }, { weekdays: [5] }],
};

const QUOTA_ROUTINE: WeekRoutinePlan = {
  startsOn: null,
  publishedOn: '2026-11-30',
  days: [{ weekdays: [] }, { weekdays: [] }, { weekdays: [] }],
};

const done = (mealId: string, localDate: string) => ({
  mealId,
  localDate,
  status: 'done' as const,
});

function build(overrides: Partial<WeekInput> = {}): WeekView {
  const view = buildWeek({
    today: TODAY,
    diet: null,
    routine: null,
    meals: [],
    workoutDays: [],
    ...overrides,
  });
  if (view === null) {
    throw new Error('la semana de prueba debería existir');
  }
  return view;
}

describe('weekPeriods', () => {
  it('da la semana de lunes a domingo, los siete días hasta ayer y los registros hasta hoy', () => {
    expect(weekPeriods('2026-12-09')).toEqual({
      week: { from: '2026-12-07', to: '2026-12-13' },
      adherence: { from: '2026-12-02', to: '2026-12-08' },
      records: { from: '2026-12-02', to: '2026-12-09' },
    });
  });

  it('un lunes la semana empieza hoy y un domingo acaba hoy', () => {
    expect(weekPeriods('2026-12-07')?.week).toEqual({ from: '2026-12-07', to: '2026-12-13' });
    expect(weekPeriods('2026-12-13')?.week).toEqual({ from: '2026-12-07', to: '2026-12-13' });
  });

  it('la adherencia acaba ayer aunque ayer fuera de la semana anterior', () => {
    expect(weekPeriods('2026-12-07')?.adherence).toEqual({
      from: '2026-11-30',
      to: '2026-12-06',
    });
  });

  it('cruza el cambio de año', () => {
    expect(weekPeriods('2027-01-01')).toEqual({
      week: { from: '2026-12-28', to: '2027-01-03' },
      adherence: { from: '2026-12-25', to: '2026-12-31' },
      records: { from: '2026-12-25', to: '2027-01-01' },
    });
  });

  it('devuelve null con un día que no existe', () => {
    expect(weekPeriods('2026-02-30')).toBeNull();
    expect(weekPeriods('mañana')).toBeNull();
  });
});

describe('buildWeek: los siete días', () => {
  it('devuelve null con un día que no existe', () => {
    expect(
      buildWeek({ today: 'nunca', diet: null, routine: null, meals: [], workoutDays: [] }),
    ).toBeNull();
  });

  it('enseña de lunes a domingo, con su número de día de la semana', () => {
    const { days } = build();
    expect(days.map((day) => day.date)).toEqual([
      '2026-12-07',
      '2026-12-08',
      '2026-12-09',
      '2026-12-10',
      '2026-12-11',
      '2026-12-12',
      '2026-12-13',
    ]);
    expect(days.map((day) => day.weekday)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it('marca los anteriores a hoy como pasados, hoy y los siguientes como futuros', () => {
    const { days } = build();
    expect(days.map((day) => day.when)).toEqual([
      'past',
      'past',
      'today',
      'future',
      'future',
      'future',
      'future',
    ]);
  });

  it('sin ningún plan no hay comidas ni entrenos que tocaran', () => {
    const view = build();
    for (const day of view.days) {
      expect(day.meals).toEqual({ kind: 'none' });
      expect(day.workout).toEqual({ planned: false, done: false });
    }
    expect(view.quota).toBeNull();
    expect(view.adherence.result.percent).toBeNull();
    expect(view.adherence.level).toBe('none');
  });
});

describe('buildWeek: comidas', () => {
  const meals = [
    done('m3', '2026-12-07'),
    done('m1', '2026-12-08'),
    { mealId: 'm2', localDate: '2026-12-08', status: 'skipped' as const },
  ];

  it('dice qué día de la dieta toca cada día, con su nombre y su lugar', () => {
    const { days } = build({ diet: DIET, meals });
    // El 7 toca el día B (sin nombre, el segundo) y el 8 el A (el primero).
    expect(days[0]?.meals).toMatchObject({ kind: 'day', name: null, number: 2 });
    expect(days[1]?.meals).toMatchObject({ kind: 'day', name: 'Día fuerte', number: 1 });
  });

  it('cuenta lo planificado y lo hecho de cada día; una omitida es planificada y no hecha', () => {
    const { days } = build({ diet: DIET, meals });
    expect(days[0]?.meals).toMatchObject({ planned: 1, done: 1 });
    expect(days[1]?.meals).toMatchObject({ planned: 2, done: 1 });
  });

  it('hoy y los días que vienen cuentan sus comidas aún sin hacer', () => {
    const { days } = build({ diet: DIET, meals });
    expect(days[2]?.meals).toMatchObject({ planned: 1, done: 0 });
    expect(days[3]?.meals).toMatchObject({ planned: 2, done: 0 });
  });

  it('una marca de una comida que ese día no tocaba no suma', () => {
    const { days } = build({ diet: DIET, meals: [done('m3', '2026-12-08')] });
    expect(days[1]?.meals).toMatchObject({ planned: 2, done: 0 });
  });

  it('una marca de otro día no suma en este', () => {
    const { days } = build({ diet: DIET, meals: [done('m1', '2026-12-10')] });
    expect(days[1]?.meals).toMatchObject({ planned: 2, done: 0 });
    expect(days[3]?.meals).toMatchObject({ planned: 2, done: 1 });
  });

  it('con días de la semana fijados, el día que no toca nada no tiene comidas', () => {
    const fixed: WeekDietPlan = {
      ...DIET,
      days: [
        { name: 'Lunes', weekdays: [1], meals: [{ id: 'm1' }] },
        { name: 'Jueves', weekdays: [4], meals: [{ id: 'm2' }] },
      ],
    };
    const { days } = build({ diet: fixed });
    expect(days[0]?.meals).toMatchObject({ kind: 'day', name: 'Lunes', number: 1 });
    expect(days[1]?.meals).toEqual({ kind: 'none' });
    expect(days[3]?.meals).toMatchObject({ kind: 'day', name: 'Jueves', number: 2 });
  });

  it('los días anteriores al inicio de la dieta no tienen comidas que tocaran', () => {
    const { days } = build({ diet: { ...DIET, startsOn: '2026-12-10' } });
    expect(days.slice(0, 3).map((day) => day.meals)).toEqual([
      { kind: 'none' },
      { kind: 'none' },
      { kind: 'none' },
    ]);
    // La rotación cuenta desde el inicio: el 10 toca el primer día.
    expect(days[3]?.meals).toMatchObject({ kind: 'day', number: 1 });
  });

  it('los días anteriores a la publicación no tienen comidas que tocaran', () => {
    const { days } = build({ diet: { ...DIET, publishedOn: '2026-12-09' } });
    expect(days[0]?.meals).toEqual({ kind: 'none' });
    expect(days[1]?.meals).toEqual({ kind: 'none' });
    expect(days[2]?.meals).toMatchObject({ kind: 'day', number: 1 });
  });
});

describe('buildWeek: entrenos con días fijados', () => {
  it('marca los días que tocaba entrenar y los que se entrenaron', () => {
    const { days, quota } = build({
      routine: FIXED_ROUTINE,
      workoutDays: ['2026-12-07', '2026-12-08'],
    });
    // Toca lunes, miércoles y viernes; se entrenó el lunes y también el martes, que no tocaba.
    expect(days.map((day) => day.workout)).toEqual([
      { planned: true, done: true },
      { planned: false, done: true },
      { planned: true, done: false },
      { planned: false, done: false },
      { planned: true, done: false },
      { planned: false, done: false },
      { planned: false, done: false },
    ]);
    expect(quota).toBeNull();
  });

  it('un día que se entrenó dos veces es un solo día entrenado', () => {
    const { days } = build({ routine: FIXED_ROUTINE, workoutDays: ['2026-12-07', '2026-12-07'] });
    expect(days[0]?.workout).toEqual({ planned: true, done: true });
  });
});

describe('buildWeek: una rutina con un solo día fijado', () => {
  it('basta con que un día fije su día de la semana: manda ese criterio y no hay cuota', () => {
    const routine: WeekRoutinePlan = {
      startsOn: null,
      publishedOn: '2026-11-30',
      days: [{ weekdays: [1] }, { weekdays: [] }],
    };
    const { days, quota } = build({ routine });
    expect(days.map((day) => day.workout.planned)).toEqual([
      true,
      false,
      false,
      false,
      false,
      false,
      false,
    ]);
    expect(quota).toBeNull();
  });
});

describe('buildWeek: entrenos por cuota semanal', () => {
  it('ningún día toca entrenar y la cuota son los días de la rutina', () => {
    const { days, quota } = build({
      routine: QUOTA_ROUTINE,
      workoutDays: ['2026-12-07', '2026-12-07', '2026-12-08'],
    });
    expect(days.every((day) => !day.workout.planned)).toBe(true);
    expect(days.map((day) => day.workout.done)).toEqual([
      true,
      true,
      false,
      false,
      false,
      false,
      false,
    ]);
    // Tres entrenos por semana, dos días entrenados (el lunes cuenta una vez).
    expect(quota).toEqual({ planned: 3, done: 2 });
  });

  it('entrenar más días que la cuota no la pasa', () => {
    const { quota } = build({
      routine: QUOTA_ROUTINE,
      workoutDays: ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10'],
    });
    expect(quota).toEqual({ planned: 3, done: 3 });
  });

  it('solo cuentan los entrenos de esta semana', () => {
    const { quota } = build({
      routine: QUOTA_ROUTINE,
      workoutDays: ['2026-12-05', '2026-12-06', '2026-12-08'],
    });
    expect(quota).toEqual({ planned: 3, done: 1 });
  });

  it('publicada a mitad de semana, la cuota se prorratea con los días que valen', () => {
    // Miércoles a domingo son cinco días: round(3 × 5 / 7) = 2.
    const { quota } = build({ routine: { ...QUOTA_ROUTINE, publishedOn: '2026-12-09' } });
    expect(quota).toEqual({ planned: 2, done: 0 });
  });

  it('sin entrenos que cumplir esta semana no hay cuota que enseñar', () => {
    // Un solo entreno por semana, publicada el sábado: round(1 × 2 / 7) = 0.
    const routine: WeekRoutinePlan = {
      startsOn: null,
      publishedOn: '2026-12-12',
      days: [{ weekdays: [] }],
    };
    expect(build({ routine }).quota).toBeNull();
  });

  it('una rutina sin días no tiene cuota', () => {
    expect(build({ routine: { ...QUOTA_ROUTINE, days: [] } }).quota).toBeNull();
  });

  it('una rutina que aún no ha empezado no tiene cuota', () => {
    expect(build({ routine: { ...QUOTA_ROUTINE, startsOn: '2026-12-20' } }).quota).toBeNull();
  });
});

describe('buildWeek: adherencia de los siete días hasta ayer', () => {
  it('es la de computeAdherence en ese periodo, sin contar hoy', () => {
    const meals = [done('m3', '2026-12-07'), done('m1', '2026-12-08'), done('m1', '2026-12-09')];
    const workoutDays = ['2026-12-07', '2026-12-09'];
    const view = build({ diet: DIET, routine: FIXED_ROUTINE, meals, workoutDays });
    const expected = computeAdherence({
      period: { from: '2026-12-02', to: '2026-12-08' },
      diet: {
        startsOn: null,
        publishedOn: '2026-11-30',
        days: [
          { weekdays: [], mealIds: ['m1', 'm2'] },
          { weekdays: [], mealIds: ['m3'] },
        ],
      },
      routine: FIXED_ROUTINE,
      meals,
      workouts: workoutDays.map((localDate) => ({ localDate, status: 'completed' as const })),
    });
    expect(view.adherence.period).toEqual({ from: '2026-12-02', to: '2026-12-08' });
    expect(view.adherence.result).toEqual(expected);
  });

  it('con la dieta rotando: 11 comidas planificadas y 2 hechas es un 18 %, baja', () => {
    const view = build({
      diet: DIET,
      meals: [done('m3', '2026-12-07'), done('m1', '2026-12-08')],
    });
    expect(view.adherence.result.meals).toEqual({ planned: 11, done: 2 });
    expect(view.adherence.result.percent).toBe(18);
    expect(view.adherence.level).toBe('low');
  });

  it('lo marcado hoy no sube la adherencia de ayer ni la baja lo pendiente de hoy', () => {
    const before = build({ diet: DIET, meals: [] });
    const after = build({ diet: DIET, meals: [done('m3', '2026-12-09')] });
    expect(after.adherence.result).toEqual(before.adherence.result);
  });

  it('con cuota semanal: tres entrenos planificados y dos hechos es un 67 %, media', () => {
    const view = build({ routine: QUOTA_ROUTINE, workoutDays: ['2026-12-07', '2026-12-08'] });
    expect(view.adherence.result.workouts).toEqual({ planned: 3, done: 2 });
    expect(view.adherence.result.percent).toBe(67);
    expect(view.adherence.level).toBe('medium');
  });

  it('comidas y entrenos suman en la misma cuenta, y todo hecho es alta', () => {
    const view = build({
      diet: { ...DIET, days: [{ name: null, weekdays: [], meals: [{ id: 'm1' }] }] },
      routine: QUOTA_ROUTINE,
      meals: ['02', '03', '04', '05', '06', '07', '08'].map((day) => done('m1', `2026-12-${day}`)),
      workoutDays: ['2026-12-02', '2026-12-04', '2026-12-06'],
    });
    expect(view.adherence.result).toMatchObject({ planned: 10, done: 10, percent: 100 });
    expect(view.adherence.level).toBe('high');
  });

  it('un plan publicado hoy aún no tiene nada contra lo que puntuar', () => {
    const view = build({ diet: { ...DIET, publishedOn: TODAY }, routine: null });
    expect(view.adherence.result.percent).toBeNull();
    expect(view.adherence.level).toBe('none');
  });
});
