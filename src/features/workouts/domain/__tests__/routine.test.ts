import {
  findWorkoutDay,
  findWorkoutExercise,
  formatReps,
  safeVideoUrl,
  sortWorkoutDays,
  workoutView,
  type WorkoutDay,
  type WorkoutExercise,
  type WorkoutPlan,
} from '../routine';

const exercise = (
  id: string,
  position: number,
  overrides: Partial<WorkoutExercise> = {},
): WorkoutExercise => ({
  id,
  position,
  name: `Ejercicio ${id}`,
  sets: 3,
  repsMin: 8,
  repsMax: 12,
  restSeconds: null,
  targetRpe: null,
  notes: null,
  info: null,
  ...overrides,
});

const day = (id: string, position: number, overrides: Partial<WorkoutDay> = {}): WorkoutDay => ({
  id,
  position,
  name: null,
  weekdays: [],
  exercises: [],
  ...overrides,
});

const planOf = (
  days: readonly WorkoutDay[],
  overrides: Partial<WorkoutPlan> = {},
): WorkoutPlan => ({
  id: 'plan-1',
  name: 'Fuerza',
  startsOn: null,
  publishedOn: '2026-12-01',
  days,
  ...overrides,
});

// 2026-12-07 es lunes (1) y 2026-12-09 miércoles (3).
const MONDAY = '2026-12-07';
const WEDNESDAY = '2026-12-09';

describe('sortWorkoutDays', () => {
  it('ordena los días y los ejercicios de cada día por position, sin tocar lo recibido', () => {
    const days = [
      day('b', 1, { exercises: [exercise('x2', 1), exercise('x1', 0)] }),
      day('a', 0, { exercises: [exercise('y2', 5), exercise('y1', 2)] }),
    ];

    const sorted = sortWorkoutDays(days);

    expect(sorted.map((item) => item.id)).toEqual(['a', 'b']);
    expect(sorted[0]?.exercises.map((item) => item.id)).toEqual(['y1', 'y2']);
    expect(sorted[1]?.exercises.map((item) => item.id)).toEqual(['x1', 'x2']);
    expect(days.map((item) => item.id)).toEqual(['b', 'a']);
    expect(days[0]?.exercises.map((item) => item.id)).toEqual(['x2', 'x1']);
  });
});

describe('workoutView', () => {
  it('sin rutina vigente: none', () => {
    expect(workoutView(null, MONDAY)).toEqual({ kind: 'none' });
  });

  it('con rutina sin días: empty', () => {
    const plan = planOf([]);
    expect(workoutView(plan, MONDAY)).toEqual({ kind: 'empty', plan });
  });

  it('con fecha de inicio futura: not-started, aunque hoy tocara un día', () => {
    const plan = planOf([day('d1', 0, { weekdays: [1] })], { startsOn: '2026-12-08' });
    expect(workoutView(plan, MONDAY)).toEqual({
      kind: 'not-started',
      plan,
      startsOn: '2026-12-08',
    });
  });

  it('el mismo día de inicio ya cuenta como empezada', () => {
    const plan = planOf([day('d1', 0, { weekdays: [1] })], { startsOn: MONDAY });
    expect(workoutView(plan, MONDAY).kind).toBe('day');
  });

  it('con fecha de inicio pasada o sin ella, empieza', () => {
    const days = [day('d1', 0, { weekdays: [1] })];
    expect(workoutView(planOf(days, { startsOn: '2026-12-01' }), MONDAY).kind).toBe('day');
    expect(workoutView(planOf(days), MONDAY).kind).toBe('day');
  });

  it('una fecha de inicio que no es fecha no impide empezar', () => {
    const plan = planOf([day('d1', 0, { weekdays: [1] })], { startsOn: 'pronto' });
    expect(workoutView(plan, MONDAY).kind).toBe('day');
  });

  it('con días de la semana: toca el primer día cuyo weekdays incluye hoy, con su lugar en la rutina', () => {
    const push = day('push', 0, { weekdays: [1, 4] });
    const pull = day('pull', 1, { weekdays: [3] });
    const plan = planOf([push, pull]);

    expect(workoutView(plan, MONDAY)).toEqual({ kind: 'day', plan, day: push, number: 1 });
    expect(workoutView(plan, WEDNESDAY)).toEqual({ kind: 'day', plan, day: pull, number: 2 });
  });

  it('si dos días comparten el día de la semana, manda el primero', () => {
    const first = day('first', 0, { weekdays: [1] });
    const second = day('second', 1, { weekdays: [1] });
    const view = workoutView(planOf([first, second]), MONDAY);

    expect(view.kind === 'day' && view.day.id).toBe('first');
  });

  it('con días de la semana pero ninguno es hoy: rest', () => {
    const plan = planOf([day('d1', 0, { weekdays: [2] }), day('d2', 1, { weekdays: [4] })]);
    expect(workoutView(plan, MONDAY)).toEqual({ kind: 'rest', plan });
  });

  it('si algún día tiene día de la semana, un día sin ellos no toca nunca', () => {
    const plan = planOf([day('free', 0), day('dated', 1, { weekdays: [2] })]);
    expect(workoutView(plan, MONDAY).kind).toBe('rest');
  });

  it('sin ningún día de la semana NO rota por el calendario: la persona elige', () => {
    const plan = planOf([day('d1', 0), day('d2', 1), day('d3', 2)]);
    expect(workoutView(plan, MONDAY)).toEqual({ kind: 'choose', plan });
    expect(workoutView(plan, WEDNESDAY)).toEqual({ kind: 'choose', plan });
  });

  it('una fecha que no es de calendario no hace tocar ningún día (rest), pero no lanza', () => {
    const plan = planOf([day('d1', 0, { weekdays: [1] })]);
    expect(workoutView(plan, 'no-es-una-fecha').kind).toBe('rest');
  });
});

describe('findWorkoutDay', () => {
  const plan = planOf([day('a', 0), day('b', 1)]);

  it('da el día y su lugar en la rutina (desde 1)', () => {
    expect(findWorkoutDay(plan, 'b')).toEqual({ day: plan.days[1], number: 2 });
    expect(findWorkoutDay(plan, 'a')).toEqual({ day: plan.days[0], number: 1 });
  });

  it('un día que ya no está da null', () => {
    expect(findWorkoutDay(plan, 'z')).toBeNull();
  });
});

describe('findWorkoutExercise', () => {
  const target = exercise('x2', 0);
  const plan = planOf([
    day('a', 0, { exercises: [exercise('x1', 0)] }),
    day('b', 1, { exercises: [target] }),
  ]);

  it('busca en todos los días de la rutina', () => {
    expect(findWorkoutExercise(plan, 'x2')).toBe(target);
    expect(findWorkoutExercise(plan, 'x1')?.id).toBe('x1');
  });

  it('un ejercicio que ya no está da null', () => {
    expect(findWorkoutExercise(plan, 'z')).toBeNull();
  });
});

describe('formatReps', () => {
  it('un solo número si el mínimo y el máximo son iguales, y un rango si no', () => {
    expect(formatReps(10, 10)).toBe('10');
    expect(formatReps(8, 12)).toBe('8–12');
  });
});

describe('safeVideoUrl', () => {
  it('deja pasar un enlace https', () => {
    expect(safeVideoUrl('https://www.youtube.com/watch?v=abc123')).toBe(
      'https://www.youtube.com/watch?v=abc123',
    );
  });

  it.each([
    ['nulo', null],
    ['vacío', ''],
    ['http', 'http://example.com/v'],
    ['javascript', 'javascript:alert(1)'],
    ['intent', 'intent://scan/#Intent;scheme=zxing;end'],
    ['sin esquema', 'example.com/v'],
    ['solo el esquema', 'https://'],
    ['con espacios', 'https://example.com/a b'],
    ['con salto de línea', 'https://example.com/a\nb'],
    ['con barra invertida', 'https://example.com\\evil'],
    ['con mayúsculas en el esquema', 'HTTPS://example.com'],
    ['con otro esquema delante', 'javascript:void(0)//https://example.com'],
    ['con texto pegado delante', 'xhttps://example.com'],
  ])('descarta %s', (_name, value) => {
    expect(safeVideoUrl(value)).toBeNull();
  });
});
