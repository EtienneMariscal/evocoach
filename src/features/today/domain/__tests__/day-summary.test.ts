import { daySummary, ratioOf } from '../day-summary';
import type { TodayDay, TodayMeal } from '../today-plan';

const meal = (id: string, kcal: number, proteinG: number, carbsG = 0, fatG = 0): TodayMeal => ({
  id,
  position: 0,
  mealType: 'other',
  label: null,
  items: [
    {
      id: `${id}-i`,
      position: 0,
      foodName: 'Algo',
      quantityG: 100,
      kcal,
      proteinG,
      carbsG,
      fatG,
      fiberG: null,
    },
  ],
});
const dayOf = (...meals: TodayMeal[]): TodayDay => ({
  id: 'd',
  position: 0,
  name: null,
  weekdays: [],
  meals,
});
const mark = (mealId: string, status: 'done' | 'skipped' = 'done') => ({
  id: `c-${mealId}`,
  mealId,
  status,
});

describe('daySummary', () => {
  const day = dayOf(meal('a', 500.4, 30.6, 50, 10), meal('b', 700, 40, 80, 20));

  it('suma solo las comidas hechas y lo compara con lo que suma el día, en enteros', () => {
    expect(daySummary(day, [mark('a')])).toEqual({
      kcal: { done: 500, planned: 1200 },
      proteinG: { done: 31, planned: 71 },
      carbsG: { done: 50, planned: 130 },
      fatG: { done: 10, planned: 30 },
      meals: { done: 1, planned: 2 },
    });
  });

  it('una comida omitida, o de otro día del plan, no cuenta', () => {
    expect(daySummary(day, [mark('a', 'skipped'), mark('z')])).toMatchObject({
      kcal: { done: 0, planned: 1200 },
      meals: { done: 0, planned: 2 },
    });
  });

  it('con todas hechas no queda nada, aunque haya decimales', () => {
    const summary = daySummary(day, [mark('a'), mark('b')]);
    expect(summary?.kcal).toEqual({ done: 1200, planned: 1200 });
    expect(summary?.meals).toEqual({ done: 2, planned: 2 });
  });

  it('sin comidas, o con comidas sin kcal, no hay nada que medir', () => {
    expect(daySummary(dayOf(), [])).toBeNull();
    expect(daySummary(dayOf(meal('a', 0, 0)), [])).toBeNull();
  });
});

describe('ratioOf', () => {
  it.each([
    [0, 0, 0],
    [0, 10, 0],
    [5, 10, 0.5],
    [10, 10, 1],
    [12, 10, 1],
  ])('%d de %d es %d', (done, planned, expected) => {
    expect(ratioOf({ done, planned })).toBe(expected);
  });
});
