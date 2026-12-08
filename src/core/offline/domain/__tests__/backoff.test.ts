import { BACKOFF_BASE_MS, BACKOFF_MAX_MS, backoffDelayMs } from '../backoff';

describe('backoffDelayMs', () => {
  const lowest = (attempts: number) => backoffDelayMs(attempts, () => 0);
  const highest = (attempts: number) => backoffDelayMs(attempts, () => 1);

  it('espera entre la mitad y el total de un tiempo que se duplica en cada fallo', () => {
    expect([1, 2, 3, 4].map(lowest)).toEqual([1000, 2000, 4000, 8000]);
    expect([1, 2, 3, 4].map(highest)).toEqual([2000, 4000, 8000, 16_000]);
  });

  it('parte de 2 s y tiene un tope de 5 minutos', () => {
    expect(BACKOFF_BASE_MS).toBe(2000);
    expect(BACKOFF_MAX_MS).toBe(300_000);
    expect(highest(1)).toBe(BACKOFF_BASE_MS);
    expect(highest(8)).toBe(256_000);
    expect(highest(9)).toBe(BACKOFF_MAX_MS);
    expect(highest(100)).toBe(BACKOFF_MAX_MS);
    expect(lowest(100)).toBe(BACKOFF_MAX_MS / 2);
  });

  it('no crece más allá del tope aunque los fallos sean muchísimos', () => {
    expect(highest(10_000)).toBe(BACKOFF_MAX_MS);
  });

  it('el azar solo mueve la espera dentro de su margen', () => {
    for (const attempts of [1, 3, 6, 12]) {
      const middle = backoffDelayMs(attempts, () => 0.5);
      expect(middle).toBeGreaterThanOrEqual(lowest(attempts));
      expect(middle).toBeLessThanOrEqual(highest(attempts));
    }
    expect(backoffDelayMs(2, () => 0.5)).toBe(3000);
  });

  it('menos de un fallo cuenta como el primero', () => {
    expect(highest(0)).toBe(highest(1));
    expect(highest(-3)).toBe(highest(1));
  });

  it('un número de fallos con decimales cuenta como su parte entera', () => {
    expect(highest(2.9)).toBe(highest(2));
    expect(lowest(3.5)).toBe(lowest(3));
    expect(highest(0.9)).toBe(highest(1));
  });

  it('es un número entero de milisegundos', () => {
    expect(Number.isInteger(backoffDelayMs(3, () => 0.123456))).toBe(true);
  });

  it('sin azar inyectado usa Math.random y queda en su margen', () => {
    const delay = backoffDelayMs(4);
    expect(delay).toBeGreaterThanOrEqual(lowest(4));
    expect(delay).toBeLessThanOrEqual(highest(4));

    const random = jest.spyOn(Math, 'random').mockReturnValue(0.5);
    try {
      expect(backoffDelayMs(2)).toBe(3000);
      expect(random).toHaveBeenCalledTimes(1);
    } finally {
      random.mockRestore();
    }
  });
});
