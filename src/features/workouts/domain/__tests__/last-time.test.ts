import { lastTimeFor, type PastSet, type PastWorkout, previousSet } from '../last-time';

const pastSet = (
  routineExerciseId: string,
  setIndex: number,
  overrides: Partial<PastSet> = {},
): PastSet => ({ routineExerciseId, setIndex, reps: 8, weightKg: 40, ...overrides });

const workout = (id: string, localDate: string, sets: readonly PastSet[]): PastWorkout => ({
  id,
  localDate,
  sets,
});

describe('lastTimeFor', () => {
  it('sin entrenos anteriores es null', () => {
    expect(lastTimeFor([], 'e1')).toBeNull();
  });

  it('si el ejercicio nunca se hizo es null', () => {
    const history = [workout('w1', '2026-12-07', [pastSet('e2', 1)])];

    expect(lastTimeFor(history, 'e1')).toBeNull();
  });

  it('un entreno sin series no cuenta', () => {
    expect(lastTimeFor([workout('w1', '2026-12-07', [])], 'e1')).toBeNull();
  });

  it('da la fecha y las series de ese ejercicio en ese entreno', () => {
    const history = [
      workout('w1', '2026-12-07', [pastSet('e1', 1, { reps: 8, weightKg: 60 }), pastSet('e2', 1)]),
    ];

    expect(lastTimeFor(history, 'e1')).toEqual({
      localDate: '2026-12-07',
      sets: [{ routineExerciseId: 'e1', setIndex: 1, reps: 8, weightKg: 60 }],
    });
  });

  it('toma el entreno más reciente por fecha, esté donde esté en la lista', () => {
    const history = [
      workout('viejo', '2026-12-02', [pastSet('e1', 1, { weightKg: 55 })]),
      workout('nuevo', '2026-12-08', [pastSet('e1', 1, { weightKg: 60 })]),
      workout('medio', '2026-12-05', [pastSet('e1', 1, { weightKg: 57.5 })]),
    ];

    expect(lastTimeFor(history, 'e1')).toMatchObject({
      localDate: '2026-12-08',
      sets: [{ weightKg: 60 }],
    });
  });

  it('con la misma fecha manda el primero de la lista (el que la base de datos dio como más reciente)', () => {
    const history = [
      workout('tarde', '2026-12-08', [pastSet('e1', 1, { weightKg: 62 })]),
      workout('mañana', '2026-12-08', [pastSet('e1', 1, { weightKg: 60 })]),
    ];

    expect(lastTimeFor(history, 'e1')?.sets[0]?.weightKg).toBe(62);
  });

  it('un entreno reciente en que se saltó ese ejercicio no cuenta: se mira el anterior', () => {
    const history = [
      workout('nuevo', '2026-12-08', [pastSet('e2', 1)]),
      workout('viejo', '2026-12-02', [pastSet('e1', 1, { weightKg: 55 })]),
    ];

    expect(lastTimeFor(history, 'e1')).toMatchObject({ localDate: '2026-12-02' });
    expect(lastTimeFor(history, 'e2')).toMatchObject({ localDate: '2026-12-08' });
  });

  it('las series salen por número de serie y solo las de ese ejercicio', () => {
    const history = [
      workout('w1', '2026-12-07', [
        pastSet('e1', 3),
        pastSet('e2', 1),
        pastSet('e1', 1),
        pastSet('e1', 2),
      ]),
    ];

    expect(lastTimeFor(history, 'e1')?.sets.map((item) => item.setIndex)).toEqual([1, 2, 3]);
  });

  it('una serie sin carga llega con weightKg null', () => {
    const history = [workout('w1', '2026-12-07', [pastSet('e1', 1, { weightKg: null, reps: 12 })])];

    expect(lastTimeFor(history, 'e1')?.sets[0]).toMatchObject({ weightKg: null, reps: 12 });
  });

  it('no modifica el historial que recibe', () => {
    const history = [
      workout('viejo', '2026-12-02', [pastSet('e1', 2), pastSet('e1', 1)]),
      workout('nuevo', '2026-12-08', [pastSet('e1', 1)]),
    ];

    lastTimeFor(history, 'e1');

    expect(history.map((item) => item.id)).toEqual(['viejo', 'nuevo']);
    expect(history[0]?.sets.map((item) => item.setIndex)).toEqual([2, 1]);
  });
});

describe('previousSet', () => {
  it('da la serie con ese número, no la que ocupa ese lugar en la lista', () => {
    const second = { routineExerciseId: 'e1', setIndex: 2, reps: 8, weightKg: 60 };
    const lastTime = { localDate: '2026-12-07', sets: [second] };
    expect(previousSet(lastTime, 2)).toBe(second);
    expect(previousSet(lastTime, 1)).toBeNull();
    expect(previousSet(null, 1)).toBeNull();
  });
});
