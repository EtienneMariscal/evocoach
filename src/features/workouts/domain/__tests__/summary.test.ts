import type { SetLog } from '../session';
import { summarizeWorkout, type SummaryExercise } from '../summary';

const set = (
  id: string,
  routineExerciseId: string,
  setIndex: number,
  overrides: Partial<SetLog> = {},
): SetLog => ({ id, routineExerciseId, setIndex, reps: 8, weightKg: 40, rpe: null, ...overrides });

const BENCH: SummaryExercise = { id: 'e1', name: 'Press banca' };
const DIPS: SummaryExercise = { id: 'e2', name: 'Fondos' };
const SQUAT: SummaryExercise = { id: 'e3', name: 'Sentadilla' };

const TIMES = { startedAt: '2026-12-09T10:00:00.000Z', finishedAt: '2026-12-09T10:45:00.000Z' };

describe('summarizeWorkout', () => {
  it('sin ninguna serie todo es cero, no hay volumen y se sabe cuántos ejercicios tocaban', () => {
    expect(summarizeWorkout(TIMES, [], [BENCH, DIPS])).toEqual({
      durationSeconds: 2700,
      exercises: [],
      plannedExercises: 2,
      setCount: 0,
      repsTotal: 0,
      volumeKg: null,
    });
  });

  it('cuenta las series y las repeticiones de todos los ejercicios', () => {
    const sets = [
      set('s1', 'e1', 1, { reps: 8 }),
      set('s2', 'e1', 2, { reps: 6 }),
      set('s3', 'e2', 1, { reps: 12 }),
    ];

    const summary = summarizeWorkout(TIMES, sets, [BENCH, DIPS]);

    expect(summary.setCount).toBe(3);
    expect(summary.repsTotal).toBe(26);
  });

  it('el volumen es carga × repeticiones de cada serie con carga', () => {
    const sets = [
      set('s1', 'e1', 1, { weightKg: 60, reps: 8 }),
      set('s2', 'e1', 2, { weightKg: 62.5, reps: 6 }),
    ];

    expect(summarizeWorkout(TIMES, sets, [BENCH]).volumeKg).toBe(855);
  });

  it('el volumen se suma en centésimas enteras: nada de 359,20000000000005', () => {
    const sets = [
      set('s1', 'e1', 1, { weightKg: 22.5, reps: 8 }),
      set('s2', 'e1', 2, { weightKg: 22.4, reps: 8 }),
    ];

    expect(summarizeWorkout(TIMES, sets, [BENCH]).volumeKg).toBe(359.2);
  });

  it('una carga cuya multiplicación por 100 no es exacta no pierde una centésima (1,15 × 10 = 11,5)', () => {
    const sets = [set('s1', 'e1', 1, { weightKg: 1.15, reps: 10 })];

    expect(summarizeWorkout(TIMES, sets, [BENCH]).volumeKg).toBe(11.5);
  });

  it('una serie sin carga cuenta en series y repeticiones, pero no suma volumen', () => {
    const sets = [
      set('s1', 'e1', 1, { weightKg: 50, reps: 10 }),
      set('s2', 'e2', 1, { weightKg: null, reps: 15 }),
    ];

    const summary = summarizeWorkout(TIMES, sets, [BENCH, DIPS]);

    expect(summary.setCount).toBe(2);
    expect(summary.repsTotal).toBe(25);
    expect(summary.volumeKg).toBe(500);
  });

  it('si ninguna serie llevó carga no hay volumen (null, no 0)', () => {
    const sets = [set('s1', 'e2', 1, { weightKg: null, reps: 15 })];

    expect(summarizeWorkout(TIMES, sets, [DIPS]).volumeKg).toBeNull();
  });

  it('una serie con 0 kg escritos sí llevó carga: el volumen es 0', () => {
    const sets = [set('s1', 'e1', 1, { weightKg: 0, reps: 10 })];

    expect(summarizeWorkout(TIMES, sets, [BENCH]).volumeKg).toBe(0);
  });

  it('lista solo los ejercicios con alguna serie, en el orden de la rutina', () => {
    const sets = [set('s1', 'e3', 1), set('s2', 'e1', 1)];

    const summary = summarizeWorkout(TIMES, sets, [BENCH, DIPS, SQUAT]);

    expect(summary.exercises.map((exercise) => exercise.exerciseId)).toEqual(['e1', 'e3']);
    expect(summary.exercises.map((exercise) => exercise.name)).toEqual([
      'Press banca',
      'Sentadilla',
    ]);
    expect(summary.plannedExercises).toBe(3);
  });

  it('las series de cada ejercicio van por número de serie', () => {
    const sets = [set('s3', 'e1', 3), set('s1', 'e1', 1), set('s2', 'e1', 2)];

    const summary = summarizeWorkout(TIMES, sets, [BENCH]);

    expect(summary.exercises[0]?.sets.map((item) => item.id)).toEqual(['s1', 's2', 's3']);
  });

  it('una serie de un ejercicio que ya no está en la rutina no cuenta en ningún total', () => {
    const sets = [set('s1', 'e1', 1, { weightKg: 50, reps: 10 }), set('x', 'e-quitado', 1)];

    const summary = summarizeWorkout(TIMES, sets, [BENCH]);

    expect(summary.setCount).toBe(1);
    expect(summary.repsTotal).toBe(10);
    expect(summary.volumeKg).toBe(500);
    expect(summary.exercises).toHaveLength(1);
  });

  it('la duración sale de las horas del entreno, y es null si falta alguna', () => {
    expect(summarizeWorkout(TIMES, [], []).durationSeconds).toBe(2700);
    expect(
      summarizeWorkout({ startedAt: null, finishedAt: TIMES.finishedAt }, [], []).durationSeconds,
    ).toBeNull();
    expect(
      summarizeWorkout({ startedAt: TIMES.startedAt, finishedAt: null }, [], []).durationSeconds,
    ).toBeNull();
  });

  it('no modifica las series que recibe', () => {
    const sets = [set('s2', 'e1', 2), set('s1', 'e1', 1)];

    summarizeWorkout(TIMES, sets, [BENCH]);

    expect(sets.map((item) => item.id)).toEqual(['s2', 's1']);
  });
});
