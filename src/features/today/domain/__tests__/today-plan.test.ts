import {
  sortTodayDays,
  todayView,
  type TodayDay,
  type TodayItem,
  type TodayMeal,
  type TodayPlan,
} from '../today-plan';

const item = (id: string, position: number): TodayItem => ({
  id,
  position,
  foodName: id,
  quantityG: 100,
  kcal: 100,
  proteinG: 10,
  carbsG: 10,
  fatG: 1,
  fiberG: null,
});

const meal = (id: string, position: number, items: readonly TodayItem[] = []): TodayMeal => ({
  id,
  position,
  mealType: 'lunch',
  label: null,
  items,
});

const day = (id: string, position: number, weekdays: readonly number[] = []): TodayDay => ({
  id,
  position,
  name: null,
  weekdays,
  meals: [],
});

const plan = (days: readonly TodayDay[], overrides: Partial<TodayPlan> = {}): TodayPlan => ({
  id: 'plan-1',
  name: 'Definición',
  startsOn: null,
  publishedOn: '2026-12-01',
  days,
  ...overrides,
});

/** Lunes 7 de diciembre de 2026 (día 1 de la semana ISO) y sus siguientes. */
const MON = '2026-12-07';
const TUE = '2026-12-08';
const WED = '2026-12-09';
const SUN = '2026-12-13';

describe('todayView · sin plan o sin días', () => {
  it('sin plan vigente no hay dieta', () => {
    expect(todayView(null, MON)).toEqual({ kind: 'none' });
  });

  it('un plan sin días está vacío', () => {
    const empty = plan([]);
    expect(todayView(empty, MON)).toEqual({ kind: 'empty', plan: empty });
  });
});

describe('todayView · fecha de inicio', () => {
  const days = [day('d1', 0)];

  it('si empieza mañana, aún no ha empezado', () => {
    const later = plan(days, { startsOn: '2026-12-08' });
    expect(todayView(later, MON)).toEqual({
      kind: 'not-started',
      plan: later,
      startsOn: '2026-12-08',
    });
  });

  it('si empieza hoy o empezó antes, ya toca', () => {
    expect(todayView(plan(days, { startsOn: MON }), MON).kind).toBe('day');
    expect(todayView(plan(days, { startsOn: '2026-11-01' }), MON).kind).toBe('day');
  });

  it('un plan sin días está vacío aunque aún no haya empezado', () => {
    const empty = plan([], { startsOn: '2026-12-08' });
    expect(todayView(empty, MON)).toEqual({ kind: 'empty', plan: empty });
  });

  it('una fecha de inicio que no es una fecha no esconde la dieta: toca el primer día', () => {
    const two = [day('d1', 0), day('d2', 1)];
    const broken = plan(two, { startsOn: '2026-02-30' });
    expect(todayView(broken, MON)).toMatchObject({ kind: 'day', day: { id: 'd1' }, number: 1 });
  });

  it('con días de la semana, un plan que aún no ha empezado tampoco toca', () => {
    const later = plan([day('d1', 0, [1])], { startsOn: '2026-12-14' });
    expect(todayView(later, MON).kind).toBe('not-started');
  });
});

describe('todayView · rotación (sin días de la semana)', () => {
  const days = [day('d1', 0), day('d2', 1), day('d3', 2)];
  const rotating = (startsOn: string | null) => plan(days, { startsOn, publishedOn: '2026-12-01' });
  const pick = (view: ReturnType<typeof todayView>) =>
    view.kind === 'day' ? `${view.day.id}:${view.number}` : view.kind;

  it('el primer día toca el día de inicio, el segundo al siguiente y vuelve a empezar', () => {
    const start = rotating('2026-12-07');
    expect(pick(todayView(start, '2026-12-07'))).toBe('d1:1');
    expect(pick(todayView(start, '2026-12-08'))).toBe('d2:2');
    expect(pick(todayView(start, '2026-12-09'))).toBe('d3:3');
    expect(pick(todayView(start, '2026-12-10'))).toBe('d1:1');
    expect(pick(todayView(start, '2027-01-06'))).toBe('d1:1');
  });

  it('sin fecha de inicio cuenta desde el día en que se publicó', () => {
    const published = rotating(null);
    expect(pick(todayView(published, '2026-12-01'))).toBe('d1:1');
    expect(pick(todayView(published, '2026-12-02'))).toBe('d2:2');
    expect(pick(todayView(published, '2026-12-03'))).toBe('d3:3');
    expect(pick(todayView(published, '2026-12-04'))).toBe('d1:1');
  });

  it('la fecha de inicio manda sobre la de publicación', () => {
    const both = plan(days, { startsOn: '2026-12-05', publishedOn: '2026-12-01' });
    expect(pick(todayView(both, '2026-12-05'))).toBe('d1:1');
  });

  it('un día publicado «en el futuro» (por la zona horaria) toca el primero, no uno negativo', () => {
    const early = plan(days, { publishedOn: '2026-12-08' });
    expect(pick(todayView(early, '2026-12-07'))).toBe('d1:1');
  });

  it('un plan de un solo día es la misma dieta todos los días', () => {
    const single = plan([day('d1', 0)]);
    expect(pick(todayView(single, '2026-12-01'))).toBe('d1:1');
    expect(pick(todayView(single, '2027-06-30'))).toBe('d1:1');
  });

  it('cruza el cambio de año y de mes sin descuadrarse', () => {
    const start = rotating('2026-12-30');
    expect(pick(todayView(start, '2026-12-31'))).toBe('d2:2');
    expect(pick(todayView(start, '2027-01-01'))).toBe('d3:3');
    expect(pick(todayView(start, '2027-01-02'))).toBe('d1:1');
  });
});

describe('todayView · con días de la semana', () => {
  const monday = day('lunes', 0, [1]);
  const midweek = day('entre-semana', 1, [3, 4]);
  const weekend = day('finde', 2, [6, 7]);
  const weekly = plan([monday, midweek, weekend]);

  it('toca el día cuyo día de la semana incluye hoy', () => {
    const view = todayView(weekly, MON);
    expect(view).toMatchObject({ kind: 'day', day: { id: 'lunes' }, number: 1 });
    expect(todayView(weekly, WED)).toMatchObject({
      kind: 'day',
      day: { id: 'entre-semana' },
      number: 2,
    });
    expect(todayView(weekly, SUN)).toMatchObject({ kind: 'day', day: { id: 'finde' }, number: 3 });
  });

  it('si hoy no toca ninguno, es día de descanso', () => {
    expect(todayView(weekly, TUE)).toEqual({ kind: 'rest', plan: weekly });
  });

  it('un día sin días de la semana no toca nunca cuando otro sí los tiene', () => {
    const mixed = plan([day('suelto', 0), day('lunes', 1, [1])]);
    expect(todayView(mixed, TUE)).toEqual({ kind: 'rest', plan: mixed });
    expect(todayView(mixed, MON)).toMatchObject({ kind: 'day', day: { id: 'lunes' }, number: 2 });
  });

  it('si dos días incluyen el mismo día de la semana, toca el primero', () => {
    const twice = plan([day('a', 0, [1, 2]), day('b', 1, [2])]);
    expect(todayView(twice, TUE)).toMatchObject({ kind: 'day', day: { id: 'a' }, number: 1 });
  });

  it('con una fecha de hoy que no existe no toca ningún día de la semana', () => {
    expect(todayView(weekly, '2026-02-30')).toEqual({ kind: 'rest', plan: weekly });
  });
});

describe('sortTodayDays', () => {
  it('ordena días, comidas y alimentos por posición sin tocar la lista original', () => {
    const messy: readonly TodayDay[] = [
      {
        ...day('d2', 1),
        meals: [meal('m1', 0)],
      },
      {
        ...day('d1', 0),
        meals: [meal('m3', 2), meal('m2', 1, [item('i2', 1), item('i1', 0)])],
      },
    ];

    const sorted = sortTodayDays(messy);

    expect(sorted.map((d) => d.id)).toEqual(['d1', 'd2']);
    expect(sorted[0]?.meals.map((m) => m.id)).toEqual(['m2', 'm3']);
    expect(sorted[0]?.meals[0]?.items.map((i) => i.id)).toEqual(['i1', 'i2']);
    expect(messy.map((d) => d.id)).toEqual(['d2', 'd1']);
    expect(messy[1]?.meals.map((m) => m.id)).toEqual(['m3', 'm2']);
    expect(messy[1]?.meals[1]?.items.map((i) => i.id)).toEqual(['i2', 'i1']);
  });
});
