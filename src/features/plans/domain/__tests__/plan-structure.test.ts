import type { PlanSummary } from '../plan';
import {
  MEAL_TYPES,
  isPlanEditable,
  nextPosition,
  sortDays,
  type PlanDay,
} from '../plan-structure';

const day = (id: string, position: number, meals: PlanDay['meals'] = []): PlanDay => ({
  id,
  position,
  name: null,
  meals,
});

const meal = (id: string, position: number) => ({
  id,
  position,
  mealType: 'lunch' as const,
  label: null,
});

describe('sortDays', () => {
  it('ordena los días y las comidas de cada día por su posición', () => {
    const sorted = sortDays([
      day('b', 2, [meal('m3', 5), meal('m1', 0), meal('m2', 3)]),
      day('a', 0),
      day('c', 1),
    ]);

    expect(sorted.map((d) => d.id)).toEqual(['a', 'c', 'b']);
    expect(sorted[2]?.meals.map((m) => m.id)).toEqual(['m1', 'm2', 'm3']);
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
