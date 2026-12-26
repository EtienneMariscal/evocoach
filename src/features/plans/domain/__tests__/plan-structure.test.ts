import type { PlanSummary } from '../plan';
import {
  MEAL_TYPES,
  isPlanEditable,
  moveId,
  nextPosition,
  sortDays,
  type DietItem,
  type DietMeal,
  type PlanDay,
  type RoutineExercise,
} from '../plan-structure';

const STAMP = '2026-12-04T10:00:00.000000+00:00';

const day = (
  id: string,
  position: number,
  meals: PlanDay['meals'] = [],
  exercises: PlanDay['exercises'] = [],
): PlanDay => ({
  id,
  position,
  name: null,
  weekdays: [],
  meals,
  exercises,
  updatedAt: STAMP,
});

const exercise = (id: string, position: number): RoutineExercise => ({
  id,
  position,
  exerciseId: 'x',
  exerciseName: id,
  sets: 3,
  repsMin: 8,
  repsMax: 12,
  restSeconds: null,
  targetRpe: null,
  notes: null,
  updatedAt: STAMP,
});

const item = (id: string, position: number): DietItem => ({
  id,
  position,
  foodId: 'f',
  foodName: id,
  quantityG: 100,
  kcal: 0,
  proteinG: 0,
  carbsG: 0,
  fatG: 0,
  fiberG: null,
  updatedAt: STAMP,
});

const meal = (id: string, position: number, items: readonly DietItem[] = []): DietMeal => ({
  id,
  position,
  mealType: 'lunch',
  label: null,
  items,
  updatedAt: STAMP,
});

describe('sortDays', () => {
  it('ordena los días, las comidas de cada día y los alimentos de cada comida por su posición', () => {
    const sorted = sortDays([
      day('b', 2, [meal('m3', 5), meal('m1', 0, [item('i2', 4), item('i1', 0)]), meal('m2', 3)]),
      day('a', 0),
      day('c', 1),
    ]);

    expect(sorted.map((d) => d.id)).toEqual(['a', 'c', 'b']);
    expect(sorted[2]?.meals.map((m) => m.id)).toEqual(['m1', 'm2', 'm3']);
    expect(sorted[2]?.meals[0]?.items.map((i) => i.id)).toEqual(['i1', 'i2']);
  });

  it('ordena también los ejercicios de cada día por su posición (T4.12)', () => {
    const sorted = sortDays([
      day('b', 1, [], [exercise('e3', 7), exercise('e1', 0), exercise('e2', 2)]),
      day('a', 0, [], [exercise('e5', 1), exercise('e4', 0)]),
    ]);

    expect(sorted.map((d) => d.id)).toEqual(['a', 'b']);
    expect(sorted[0]?.exercises.map((e) => e.id)).toEqual(['e4', 'e5']);
    expect(sorted[1]?.exercises.map((e) => e.id)).toEqual(['e1', 'e2', 'e3']);
  });

  it('no modifica la lista de entrada', () => {
    const input = [day('b', 1), day('a', 0)];

    sortDays(input);

    expect(input.map((d) => d.id)).toEqual(['b', 'a']);
  });
});

describe('nextPosition', () => {
  it('sin posiciones empieza en 0', () => {
    expect(nextPosition([])).toBe(0);
  });

  it('es una más que la mayor, aunque haya huecos o llegue desordenada', () => {
    expect(nextPosition([0, 1, 2])).toBe(3);
    expect(nextPosition([4, 0, 9, 2])).toBe(10);
  });
});

describe('moveId', () => {
  const ids = ['a', 'b', 'c', 'd'];

  it('sube un elemento una posición (intercambia con el anterior)', () => {
    expect(moveId(ids, 'c', 'up')).toEqual(['a', 'c', 'b', 'd']);
    expect(moveId(ids, 'b', 'up')).toEqual(['b', 'a', 'c', 'd']);
  });

  it('baja un elemento una posición (intercambia con el siguiente)', () => {
    expect(moveId(ids, 'b', 'down')).toEqual(['a', 'c', 'b', 'd']);
    expect(moveId(ids, 'c', 'down')).toEqual(['a', 'b', 'd', 'c']);
  });

  it('no mueve el primero hacia arriba ni el último hacia abajo', () => {
    expect(moveId(ids, 'a', 'up')).toBeNull();
    expect(moveId(ids, 'd', 'down')).toBeNull();
  });

  it('sí mueve el primero hacia abajo y el último hacia arriba', () => {
    expect(moveId(ids, 'a', 'down')).toEqual(['b', 'a', 'c', 'd']);
    expect(moveId(ids, 'd', 'up')).toEqual(['a', 'b', 'd', 'c']);
  });

  it('con un solo elemento no hay a dónde moverlo', () => {
    expect(moveId(['a'], 'a', 'up')).toBeNull();
    expect(moveId(['a'], 'a', 'down')).toBeNull();
  });

  it('un id que no está en la lista no se mueve', () => {
    expect(moveId(ids, 'z', 'up')).toBeNull();
    expect(moveId(ids, 'z', 'down')).toBeNull();
    expect(moveId([], 'a', 'down')).toBeNull();
  });

  it('devuelve una lista nueva y no modifica la de entrada', () => {
    const input = ['a', 'b'];

    const moved = moveId(input, 'a', 'down');

    expect(moved).not.toBe(input);
    expect(input).toEqual(['a', 'b']);
  });
});

describe('isPlanEditable', () => {
  const plan = (status: PlanSummary['status']): PlanSummary => ({
    id: 'p',
    kind: 'diet',
    name: 'p',
    status,
    clientId: null,
    updatedAt: '2026-12-04T10:00:00Z',
  });

  it('un borrador y un plan activo se editan; uno archivado, no', () => {
    expect(isPlanEditable(plan('draft'))).toBe(true);
    expect(isPlanEditable(plan('active'))).toBe(true);
    expect(isPlanEditable(plan('archived'))).toBe(false);
  });
});

describe('MEAL_TYPES', () => {
  it('son los del enum de la base de datos, en el orden del día', () => {
    expect(MEAL_TYPES).toEqual(['breakfast', 'mid_morning', 'lunch', 'snack', 'dinner', 'other']);
  });
});
