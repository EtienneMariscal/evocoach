import {
  CLIENT_HISTORY_PAGE,
  mayHaveOlderWorkouts,
  pageOfWorkouts,
  sortWorkoutHistory,
  WORKOUT_HISTORY_LIMIT,
  type WorkoutHistoryEntry,
} from '../history';

const entry = (id: string, overrides: Partial<WorkoutHistoryEntry> = {}): WorkoutHistoryEntry => ({
  id,
  planDayId: 'day-1',
  localDate: '2026-12-07',
  startedAt: '2026-12-07T09:00:00.000Z',
  finishedAt: '2026-12-07T10:00:00.000Z',
  setCount: 10,
  ...overrides,
});

const ids = (entries: readonly WorkoutHistoryEntry[]) => entries.map((item) => item.id);

describe('sortWorkoutHistory', () => {
  it('pone primero el día más reciente', () => {
    const sorted = sortWorkoutHistory([
      entry('a', { localDate: '2026-12-01' }),
      entry('b', { localDate: '2026-12-09' }),
      entry('c', { localDate: '2026-11-30' }),
      entry('d', { localDate: '2026-12-05' }),
    ]);

    expect(ids(sorted)).toEqual(['b', 'd', 'a', 'c']);
  });

  it('compara los días como días, no por la hora: el año y el mes mandan sobre el día', () => {
    const sorted = sortWorkoutHistory([
      entry('a', { localDate: '2026-02-28' }),
      entry('b', { localDate: '2025-12-31' }),
      entry('c', { localDate: '2026-03-01' }),
    ]);

    expect(ids(sorted)).toEqual(['c', 'a', 'b']);
  });

  it('con el mismo día, primero el que terminó más tarde', () => {
    const sorted = sortWorkoutHistory([
      entry('a', { finishedAt: '2026-12-07T08:00:00.000Z' }),
      entry('b', { finishedAt: '2026-12-07T19:30:00.000Z' }),
      entry('c', { finishedAt: '2026-12-07T12:00:00.000Z' }),
    ]);

    expect(ids(sorted)).toEqual(['b', 'c', 'a']);
  });

  it('la hora se compara como instante: con otra zona horaria manda el instante, no el texto', () => {
    const sorted = sortWorkoutHistory([
      // Las 12:00 en +05:00 son las 07:00 UTC: es ANTES que las 09:00 UTC aunque «12» > «09» como texto.
      entry('a', { finishedAt: '2026-12-07T12:00:00+05:00' }),
      entry('b', { finishedAt: '2026-12-07T09:00:00+00:00' }),
    ]);

    expect(ids(sorted)).toEqual(['b', 'a']);
  });

  it('una hora ilegible o ausente cuenta como la más antigua del día', () => {
    const sorted = sortWorkoutHistory([
      entry('a', { finishedAt: null }),
      entry('b', { finishedAt: 'ayer' }),
      entry('c', { finishedAt: '2026-12-07T08:00:00.000Z' }),
    ]);

    expect(sorted[0]?.id).toBe('c');
  });

  it('dos horas ilegibles empatan y se respeta el orden de entrada', () => {
    const sorted = sortWorkoutHistory([
      entry('a', { finishedAt: null }),
      entry('b', { finishedAt: null }),
    ]);

    expect(ids(sorted)).toEqual(['a', 'b']);
  });

  it('no modifica la lista que recibe', () => {
    const original = [entry('a', { localDate: '2026-12-01' }), entry('b')];

    sortWorkoutHistory(original);

    expect(ids(original)).toEqual(['a', 'b']);
  });

  it('una lista vacía queda vacía', () => {
    expect(sortWorkoutHistory([])).toEqual([]);
  });
});

describe('mayHaveOlderWorkouts', () => {
  const many = (count: number) =>
    Array.from({ length: count }, (_value, index) => entry(`e${String(index)}`));

  it('el tope de lectura es de cien entrenos', () => {
    expect(WORKOUT_HISTORY_LIMIT).toBe(100);
  });

  it('con menos entrenos que el tope no hay más', () => {
    expect(mayHaveOlderWorkouts(many(WORKOUT_HISTORY_LIMIT - 1))).toBe(false);
    expect(mayHaveOlderWorkouts([])).toBe(false);
  });

  it('al llegar al tope puede haberlos más antiguos', () => {
    expect(mayHaveOlderWorkouts(many(WORKOUT_HISTORY_LIMIT))).toBe(true);
  });
});

describe('pageOfWorkouts', () => {
  const many = (count: number) =>
    Array.from({ length: count }, (_value, index) => entry(`e${String(index)}`));

  it('la ficha del profesional enseña diez entrenos de una vez', () => {
    expect(CLIENT_HISTORY_PAGE).toBe(10);
  });

  it('enseña los primeros y dice que quedan más', () => {
    const entries = many(25);

    const page = pageOfWorkouts(entries, 10);

    expect(page.visible).toEqual(entries.slice(0, 10));
    expect(page.visible[0]?.id).toBe('e0');
    expect(page.hasMore).toBe(true);
  });

  it('con exactamente los que caben no quedan más', () => {
    const entries = many(10);

    expect(pageOfWorkouts(entries, 10)).toEqual({ visible: entries, hasMore: false });
  });

  it('con menos de los que caben los enseña todos, y sin entrenos no hay nada', () => {
    const entries = many(3);

    expect(pageOfWorkouts(entries, 10)).toEqual({ visible: entries, hasMore: false });
    expect(pageOfWorkouts([], 10)).toEqual({ visible: [], hasMore: false });
  });

  it('un entreno de más que los que caben ya es «hay más»', () => {
    expect(pageOfWorkouts(many(11), 10).hasMore).toBe(true);
    expect(pageOfWorkouts(many(11), 10).visible).toHaveLength(10);
  });

  it('no toca la lista original', () => {
    const entries = many(12);
    const copy = [...entries];

    pageOfWorkouts(entries, 5);

    expect(entries).toEqual(copy);
  });
});
