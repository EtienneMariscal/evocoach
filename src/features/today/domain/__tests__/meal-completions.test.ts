import {
  completionOf,
  isMealDone,
  withCompletion,
  withoutCompletion,
  type MealCompletion,
} from '../meal-completions';

const DONE_A: MealCompletion = { id: 'c-a', mealId: 'm-a', status: 'done' };
const SKIPPED_B: MealCompletion = { id: 'c-b', mealId: 'm-b', status: 'skipped' };
const DONE_C: MealCompletion = { id: 'c-c', mealId: 'm-c', status: 'done' };

describe('completionOf', () => {
  it('da la marca de esa comida y undefined si no la hay', () => {
    expect(completionOf([DONE_A, SKIPPED_B], 'm-b')).toBe(SKIPPED_B);
    expect(completionOf([DONE_A, SKIPPED_B], 'm-z')).toBeUndefined();
    expect(completionOf([], 'm-a')).toBeUndefined();
  });
});

describe('isMealDone', () => {
  it('solo una comida marcada hecha cuenta como hecha', () => {
    expect(isMealDone([DONE_A, SKIPPED_B], 'm-a')).toBe(true);
  });

  it('una omitida o sin marca no está hecha', () => {
    expect(isMealDone([DONE_A, SKIPPED_B], 'm-b')).toBe(false);
    expect(isMealDone([DONE_A, SKIPPED_B], 'm-z')).toBe(false);
    expect(isMealDone([], 'm-a')).toBe(false);
  });
});

describe('withCompletion', () => {
  it('añade al final la marca de una comida que no tenía', () => {
    expect(withCompletion([DONE_A], DONE_C)).toEqual([DONE_A, DONE_C]);
    expect(withCompletion([], DONE_A)).toEqual([DONE_A]);
  });

  it('sustituye en su sitio la marca que había, sin tocar las demás', () => {
    const redone: MealCompletion = { id: 'c-b', mealId: 'm-b', status: 'done' };

    expect(withCompletion([DONE_A, SKIPPED_B, DONE_C], redone)).toEqual([DONE_A, redone, DONE_C]);
  });

  it('no modifica la lista de entrada', () => {
    const input = [DONE_A, SKIPPED_B];
    const copy = [...input];

    withCompletion(input, DONE_C);
    withCompletion(input, { id: 'c-b', mealId: 'm-b', status: 'done' });

    expect(input).toEqual(copy);
  });
});

describe('withoutCompletion', () => {
  it('quita solo la marca de esa comida', () => {
    expect(withoutCompletion([DONE_A, SKIPPED_B, DONE_C], 'm-b')).toEqual([DONE_A, DONE_C]);
  });

  it('si no había marca deja la lista como estaba, y no modifica la de entrada', () => {
    const input = [DONE_A];

    expect(withoutCompletion(input, 'm-z')).toEqual([DONE_A]);
    expect(withoutCompletion(input, 'm-a')).toEqual([]);
    expect(input).toEqual([DONE_A]);
  });
});
