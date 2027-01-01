import {
  REST_STEP_SECONDS,
  extendedRestEnd,
  formatClock,
  restEndsAt,
  restToStart,
  secondsLeft,
  reducedRestEnd,
} from '../rest-timer';

describe('formatClock', () => {
  it('minutos y segundos con dos cifras', () => {
    expect(formatClock(0)).toBe('0:00');
    expect(formatClock(5)).toBe('0:05');
    expect(formatClock(59)).toBe('0:59');
    expect(formatClock(60)).toBe('1:00');
    expect(formatClock(90)).toBe('1:30');
    expect(formatClock(125)).toBe('2:05');
    expect(formatClock(720)).toBe('12:00');
  });

  it('un valor negativo o que no es un número se lee como cero', () => {
    expect(formatClock(-5)).toBe('0:00');
    expect(formatClock(Number.NaN)).toBe('0:00');
    expect(formatClock(Number.POSITIVE_INFINITY)).toBe('0:00');
  });

  it('descarta los decimales', () => {
    expect(formatClock(89.9)).toBe('1:29');
  });
});

describe('secondsLeft', () => {
  it('redondea hacia arriba: con 200 ms por delante aún queda 1 s', () => {
    expect(secondsLeft(10_200, 10_000)).toBe(1);
    expect(secondsLeft(11_000, 10_000)).toBe(1);
    expect(secondsLeft(11_001, 10_000)).toBe(2);
  });

  it('llega a cero justo al final y nunca baja de cero', () => {
    expect(secondsLeft(10_000, 10_000)).toBe(0);
    expect(secondsLeft(10_000, 12_000)).toBe(0);
  });
});

describe('restEndsAt', () => {
  it('es ahora más los segundos', () => {
    expect(restEndsAt(1_000, 90)).toBe(91_000);
    expect(restEndsAt(1_000, 0)).toBe(1_000);
  });
});

describe('extendedRestEnd', () => {
  it('suma al final actual si el descanso sigue en marcha', () => {
    expect(extendedRestEnd(60_000, 10_000, REST_STEP_SECONDS)).toBe(75_000);
  });

  it('si ya había acabado, empieza otro desde ahora', () => {
    expect(extendedRestEnd(5_000, 10_000, REST_STEP_SECONDS)).toBe(25_000);
  });

  it('suma 15 s', () => {
    expect(REST_STEP_SECONDS).toBe(15);
  });
});

describe('restToStart', () => {
  it('con descanso fijado, esos segundos', () => {
    expect(restToStart(90)).toBe(90);
    expect(restToStart(1)).toBe(1);
  });

  it('sin descanso fijado no hay temporizador (no se inventa uno)', () => {
    expect(restToStart(null)).toBeNull();
  });

  it('un descanso de 0 s tampoco: no hay nada que esperar', () => {
    expect(restToStart(0)).toBeNull();
  });
});

describe('reducedRestEnd', () => {
  it('adelanta el final, y como pronto acaba ahora', () => {
    expect(reducedRestEnd(60_000, 10_000, 15)).toBe(45_000);
    expect(reducedRestEnd(20_000, 10_000, 15)).toBe(10_000);
    expect(reducedRestEnd(5000, 10_000, 15)).toBe(10_000);
  });
});
