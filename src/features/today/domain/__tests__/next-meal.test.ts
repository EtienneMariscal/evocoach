import type { MealCompletion } from '../meal-completions';
import { namedFoods, nextMeal } from '../next-meal';
import type { TodayDay, TodayMeal } from '../today-plan';

const meal = (id: string, foods: readonly string[] = ['Arroz']): TodayMeal => ({
  id,
  position: 0,
  mealType: 'other',
  label: null,
  items: foods.map((foodName, position) => ({
    id: `${id}-${position}`,
    position,
    foodName,
    quantityG: 100,
    kcal: 100,
    proteinG: 1,
    carbsG: 1,
    fatG: 1,
    fiberG: null,
  })),
});
const day = (...meals: TodayMeal[]): TodayDay => ({
  id: 'd',
  position: 0,
  name: null,
  weekdays: [],
  meals,
});
const marked = (mealId: string, status: MealCompletion['status'] = 'done'): MealCompletion => ({
  id: `c-${mealId}`,
  mealId,
  status,
});

describe('nextMeal', () => {
  const three = day(meal('a'), meal('b'), meal('c'));

  it('sin nada marcado es la primera, y luego la que sigue a la última hecha', () => {
    expect(nextMeal(three, [])?.id).toBe('a');
    expect(nextMeal(three, [marked('a')])?.id).toBe('b');
    expect(nextMeal(three, [marked('a'), marked('b')])?.id).toBe('c');
  });

  it('una que quedó atrás no vuelve a salir', () => {
    expect(nextMeal(three, [marked('b')])?.id).toBe('c');
    expect(nextMeal(three, [marked('c')])).toBeNull();
  });

  it('una omitida no cuenta como hecha', () => {
    expect(nextMeal(three, [marked('a', 'skipped')])?.id).toBe('a');
  });

  it('se salta la que no tiene alimentos; sin ninguna, null', () => {
    expect(nextMeal(day(meal('a', []), meal('b')), [])?.id).toBe('b');
    expect(nextMeal(day(meal('a', [])), [])).toBeNull();
    expect(nextMeal(day(), [])).toBeNull();
  });
});

describe('namedFoods', () => {
  it('nombra hasta tres y cuenta los demás', () => {
    expect(namedFoods(meal('a', ['Arroz', 'Pollo', 'Aceite']))).toEqual({
      names: 'Arroz, Pollo, Aceite',
      more: 0,
    });
    expect(namedFoods(meal('a', ['Arroz', 'Pollo', 'Aceite', 'Sal', 'Pan']))).toEqual({
      names: 'Arroz, Pollo, Aceite',
      more: 2,
    });
  });
});
