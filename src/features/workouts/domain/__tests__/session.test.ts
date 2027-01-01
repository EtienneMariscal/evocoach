import {
  MAX_SET_INDEX,
  rowCount,
  setAt,
  setsOfExercise,
  withSet,
  withoutSet,
  type SetLog,
  startExercise,
} from '../session';

const set = (
  id: string,
  routineExerciseId: string,
  setIndex: number,
  overrides: Partial<SetLog> = {},
): SetLog => ({ id, routineExerciseId, setIndex, reps: 8, weightKg: 40, rpe: null, ...overrides });

describe('setsOfExercise', () => {
  it('devuelve solo las series de ese ejercicio, por número de serie', () => {
    const sets = [set('s3', 'e1', 3), set('x1', 'e2', 1), set('s1', 'e1', 1), set('s2', 'e1', 2)];
    expect(setsOfExercise(sets, 'e1').map((item) => item.id)).toEqual(['s1', 's2', 's3']);
    expect(setsOfExercise(sets, 'e2').map((item) => item.id)).toEqual(['x1']);
  });

  it('un ejercicio sin series da una lista vacía y no toca la original', () => {
    const sets = [set('s2', 'e1', 2), set('s1', 'e1', 1)];
    expect(setsOfExercise(sets, 'otro')).toEqual([]);
    setsOfExercise(sets, 'e1');
    expect(sets.map((item) => item.id)).toEqual(['s2', 's1']);
  });
});

describe('setAt', () => {
  it('busca por ejercicio Y por número de serie', () => {
    const sets = [set('a', 'e1', 1), set('b', 'e2', 1), set('c', 'e1', 2)];
    expect(setAt(sets, 'e1', 1)?.id).toBe('a');
    expect(setAt(sets, 'e2', 1)?.id).toBe('b');
    expect(setAt(sets, 'e1', 2)?.id).toBe('c');
    expect(setAt(sets, 'e2', 2)).toBeUndefined();
  });
});

describe('withSet', () => {
  it('añade una serie nueva', () => {
    const result = withSet([set('a', 'e1', 1)], set('b', 'e1', 2));
    expect(result.map((item) => item.id).sort()).toEqual(['a', 'b']);
  });

  it('sustituye la que tiene su mismo id (corregir una serie)', () => {
    const result = withSet([set('a', 'e1', 1, { reps: 8 })], set('a', 'e1', 1, { reps: 10 }));
    expect(result).toHaveLength(1);
    expect(result[0]?.reps).toBe(10);
  });

  it('sustituye la que ocupa el mismo lugar con otro id (caché vieja) y nunca deja dos', () => {
    const result = withSet([set('viejo', 'e1', 1), set('b', 'e1', 2)], set('nuevo', 'e1', 1));
    expect(result.map((item) => item.id).sort()).toEqual(['b', 'nuevo']);
  });

  it('el mismo número en otro ejercicio no se toca', () => {
    const result = withSet([set('a', 'e2', 1)], set('b', 'e1', 1));
    expect(result.map((item) => item.id).sort()).toEqual(['a', 'b']);
  });

  it('la serie nueva va al final y el resto conserva su orden', () => {
    const result = withSet([set('a', 'e1', 1), set('b', 'e1', 2)], set('c', 'e1', 3));
    expect(result.map((item) => item.id)).toEqual(['a', 'b', 'c']);
  });

  it('sustituye la que tiene su mismo id aunque la caché la tuviera en otro lugar', () => {
    const result = withSet([set('a', 'e1', 1), set('b', 'e1', 2)], set('a', 'e1', 3, { reps: 12 }));
    expect(result.map((item) => item.id)).toEqual(['b', 'a']);
    expect(result.find((item) => item.id === 'a')).toMatchObject({ setIndex: 3, reps: 12 });
  });

  it('no modifica la lista de entrada', () => {
    const input = [set('a', 'e1', 1)];
    withSet(input, set('b', 'e1', 2));
    expect(input).toHaveLength(1);
  });
});

describe('withoutSet', () => {
  it('quita la serie con ese id y deja el resto', () => {
    const result = withoutSet([set('a', 'e1', 1), set('b', 'e1', 2)], 'a');
    expect(result.map((item) => item.id)).toEqual(['b']);
  });

  it('un id que no está no cambia nada', () => {
    expect(withoutSet([set('a', 'e1', 1)], 'zzz')).toHaveLength(1);
  });
});

describe('rowCount', () => {
  it('sin series registradas son las planificadas', () => {
    expect(rowCount(4, 0, [])).toBe(4);
  });

  it('un ejercicio sin series planificadas ni registradas no tiene filas', () => {
    expect(rowCount(0, 0, [])).toBe(0);
  });

  it('suma las que la persona ha añadido', () => {
    expect(rowCount(4, 2, [])).toBe(6);
  });

  it('nunca menos que la serie más alta registrada', () => {
    expect(rowCount(3, 0, [set('a', 'e1', 5)])).toBe(5);
  });

  it('las filas añadidas ya registradas no se cuentan dos veces', () => {
    expect(rowCount(3, 1, [set('a', 'e1', 4)])).toBe(4);
  });

  it('con más añadidas que registradas manda lo añadido', () => {
    expect(rowCount(3, 2, [set('a', 'e1', 4)])).toBe(5);
  });

  it('el tope es el de la base de datos', () => {
    expect(MAX_SET_INDEX).toBe(50);
    expect(rowCount(48, 10, [])).toBe(50);
    expect(rowCount(3, 0, [set('a', 'e1', 50)])).toBe(50);
  });
});

describe('startExercise', () => {
  const exercises = [
    { id: 'e1', sets: 2 },
    { id: 'e2', sets: 1 },
  ];
  const done = (routineExerciseId: string, setIndex: number) => ({
    id: `${routineExerciseId}-${setIndex}`,
    routineExerciseId,
    setIndex,
    reps: 8,
    weightKg: null,
    rpe: null,
  });

  it.each([
    ['sin nada hecho, el primero', [], 0],
    ['uno a medias', [done('e1', 1)], 0],
    ['el primero hecho', [done('e1', 1), done('e1', 2)], 1],
    ['un hueco antes', [done('e2', 1)], 0],
    ['todo hecho, el último', [done('e1', 1), done('e1', 2), done('e2', 1)], 1],
  ])('%s', (_case, sets, expected) => {
    expect(startExercise(exercises, sets)).toBe(expected);
  });

  it('sin ejercicios, 0', () => {
    expect(startExercise([], [])).toBe(0);
  });
});
