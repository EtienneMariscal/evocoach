import { buildWeek, type WeekInput } from '../week';
import { summarizeWeek } from '../week-summary';

// Miércoles 9 de diciembre de 2026: la semana va del lunes 7 al domingo 13.
const INPUT: WeekInput = {
  today: '2026-12-09',
  diet: {
    startsOn: null,
    publishedOn: '2026-11-30',
    days: [{ name: null, weekdays: [], meals: [{ id: 'm1' }, { id: 'm2' }] }],
  },
  routine: null,
  meals: [],
  workoutDays: [],
};
const routine = (...weekdays: number[][]) => ({
  startsOn: null,
  publishedOn: '2026-11-30',
  days: weekdays.map((days) => ({ weekdays: days })),
});
const summaryOf = (input: Partial<WeekInput>) => {
  const week = buildWeek({ ...INPUT, ...input });
  if (week === null) {
    throw new Error('sin semana');
  }
  return summarizeWeek(week);
};
const marks = (input: Partial<WeekInput>) => summaryOf(input).days.map((day) => day.mark);

describe('summarizeWeek', () => {
  it('con días fijos: entrenado, descanso o el número, y cuenta los que tocaban', () => {
    const input = { routine: routine([1, 3], [5]), workoutDays: ['2026-12-07', '2026-12-08'] };
    expect(marks(input)).toEqual([
      'trained',
      'trained',
      'number',
      'rest',
      'number',
      'rest',
      'rest',
    ]);
    // El martes entrenó sin que tocara: no suma a los tres que tocaban.
    expect(summaryOf(input).workouts).toEqual({ done: 1, planned: 3 });
  });

  it('con cuota semanal no se inventa descansos y usa la cuota', () => {
    const input = { routine: routine([], [], []), workoutDays: ['2026-12-07'] };
    expect(marks(input)).toEqual(['trained', ...Array<string>(6).fill('number')]);
    expect(summaryOf(input).workouts).toEqual({ done: 1, planned: 3 });
  });

  it('sin rutina no hay entrenos que contar ni descansos', () => {
    expect(marks({})).toEqual(Array<string>(7).fill('number'));
    expect(summaryOf({}).workouts).toBeNull();
  });

  it('dice si hay comidas planificadas', () => {
    expect(summaryOf({}).hasMeals).toBe(true);
    expect(summaryOf({ diet: null }).hasMeals).toBe(false);
  });
});
