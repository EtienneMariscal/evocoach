import { canFinish, durationParts, durationSeconds, finishTime, MAX_WORKOUT_MS } from '../finish';
import type { SetLog } from '../session';

const SET: SetLog = {
  id: 's1',
  routineExerciseId: 'e1',
  setIndex: 1,
  reps: 8,
  weightKg: null,
  rpe: null,
};

const START = '2026-12-09T10:00:00.000Z';
const START_MS = Date.parse(START);

describe('MAX_WORKOUT_MS', () => {
  it('son las 24 horas que admite la base (workout_logs_duration)', () => {
    expect(MAX_WORKOUT_MS).toBe(24 * 60 * 60 * 1000);
  });
});

describe('canFinish', () => {
  it('sin ninguna serie no se puede terminar', () => {
    expect(canFinish([])).toBe(false);
  });

  it('con una sola serie ya se puede', () => {
    expect(canFinish([SET])).toBe(true);
  });
});

describe('finishTime', () => {
  it('es ahora si el entreno lleva menos de 24 h', () => {
    const now = new Date(START_MS + 45 * 60 * 1000);

    expect(finishTime(START, now)).toBe(now.toISOString());
  });

  it('nunca es antes del inicio (un reloj atrasado): es el inicio', () => {
    expect(finishTime(START, new Date(START_MS - 5 * 60 * 1000))).toBe(START);
  });

  it('con «ahora» igual al inicio, es el inicio', () => {
    expect(finishTime(START, new Date(START_MS))).toBe(START);
  });

  it('con exactamente 24 h es ahora', () => {
    const now = new Date(START_MS + MAX_WORKOUT_MS);

    expect(finishTime(START, now)).toBe(now.toISOString());
  });

  it('un entreno abandonado más de 24 h se cierra con la duración máxima, no con ahora', () => {
    const now = new Date(START_MS + 3 * MAX_WORKOUT_MS);

    expect(finishTime(START, now)).toBe(new Date(START_MS + MAX_WORKOUT_MS).toISOString());
  });

  it('un milisegundo más de 24 h ya se acota', () => {
    const now = new Date(START_MS + MAX_WORKOUT_MS + 1);

    expect(finishTime(START, now)).toBe(new Date(START_MS + MAX_WORKOUT_MS).toISOString());
  });

  it('sin hora de inicio válida es ahora', () => {
    const now = new Date(START_MS);

    expect(finishTime(null, now)).toBe(now.toISOString());
    expect(finishTime('no es una fecha', now)).toBe(now.toISOString());
    expect(finishTime('', now)).toBe(now.toISOString());
  });
});

describe('durationSeconds', () => {
  it('son los segundos enteros entre el inicio y el fin', () => {
    expect(durationSeconds(START, '2026-12-09T10:45:30.000Z')).toBe(2730);
    expect(durationSeconds(START, '2026-12-09T11:00:00.000Z')).toBe(3600);
  });

  it('los milisegundos de más se descartan', () => {
    expect(durationSeconds(START, '2026-12-09T10:00:59.999Z')).toBe(59);
  });

  it('un entreno que acaba en el mismo instante en que empezó dura 0 s', () => {
    expect(durationSeconds(START, START)).toBe(0);
  });

  it('si falta alguna de las dos horas no se sabe', () => {
    expect(durationSeconds(null, START)).toBeNull();
    expect(durationSeconds(START, null)).toBeNull();
    expect(durationSeconds(null, null)).toBeNull();
  });

  it('si alguna no es una fecha no se sabe', () => {
    expect(durationSeconds('ayer', START)).toBeNull();
    expect(durationSeconds(START, 'hoy')).toBeNull();
  });

  it('si el fin va antes del inicio no se sabe', () => {
    expect(durationSeconds(START, '2026-12-09T09:59:59.000Z')).toBeNull();
  });
});

describe('durationParts', () => {
  it.each([
    [0, 0, 0],
    [59, 0, 0],
    [60, 0, 1],
    [119, 0, 1],
    [3599, 0, 59],
    [3600, 1, 0],
    [3725, 1, 2],
    [5400, 1, 30],
    [86_400, 24, 0],
  ])('%i s son %i h y %i min (los segundos de más se descartan)', (seconds, hours, minutes) => {
    expect(durationParts(seconds)).toEqual({ hours, minutes });
  });
});
