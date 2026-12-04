import {
  EXERCISE_SEARCH_LIMIT,
  mayHaveMoreExercises,
  normalizeExerciseQuery,
  type Exercise,
} from '../exercise';
import { FOOD_QUERY_MAX_LENGTH } from '../food';

function exercise(id: string): Exercise {
  return {
    id,
    name: `Ejercicio ${id}`,
    muscleGroup: null,
    equipment: null,
    instructions: null,
    videoUrl: null,
    source: 'seed',
    isOwn: false,
  };
}

describe('normalizeExerciseQuery', () => {
  it('quita los espacios de los extremos y colapsa los repetidos', () => {
    expect(normalizeExerciseQuery('  press   banca \t ')).toBe('press banca');
  });

  it('un texto vacío o de solo espacios es vacío', () => {
    expect(normalizeExerciseQuery('   ')).toBe('');
  });

  it('corta en el tope de la RPC y no toca las tildes ni las mayúsculas', () => {
    expect(normalizeExerciseQuery('x'.repeat(FOOD_QUERY_MAX_LENGTH + 5))).toHaveLength(
      FOOD_QUERY_MAX_LENGTH,
    );
    expect(normalizeExerciseQuery('Bíceps CURL')).toBe('Bíceps CURL');
  });
});

describe('mayHaveMoreExercises', () => {
  it('con menos del tope, no hay más', () => {
    expect(mayHaveMoreExercises([])).toBe(false);
    expect(
      mayHaveMoreExercises(
        Array.from({ length: EXERCISE_SEARCH_LIMIT - 1 }, (_, i) => exercise(String(i))),
      ),
    ).toBe(false);
  });

  it('con el tope lleno, puede haber más', () => {
    expect(
      mayHaveMoreExercises(
        Array.from({ length: EXERCISE_SEARCH_LIMIT }, (_, i) => exercise(String(i))),
      ),
    ).toBe(true);
  });
});
