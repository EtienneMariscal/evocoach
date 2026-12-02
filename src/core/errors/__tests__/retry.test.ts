import { AppError } from '../app-error';
import { MAX_QUERY_RETRIES, createRetryDelay, isRetryableError, shouldRetry } from '../retry';

describe('isRetryableError', () => {
  it('es pasajero lo de la red y lo del servidor', () => {
    expect(isRetryableError(new AppError('network'))).toBe(true);
    expect(isRetryableError(new AppError('server'))).toBe(true);
    expect(isRetryableError({ code: 'PGRST000', message: 'x' })).toBe(true);
    expect(isRetryableError(new TypeError('Network request failed'))).toBe(true);
  });

  it('no lo es un 4xx, la RLS ni un error de negocio', () => {
    for (const code of ['forbidden', 'auth', 'conflict', 'validation', 'rate_limited'] as const) {
      expect(isRetryableError(new AppError(code))).toBe(false);
    }
    expect(
      isRetryableError({ code: '42501', message: 'new row violates row-level security' }),
    ).toBe(false);
    expect(isRetryableError({ status: 403 })).toBe(false);
  });

  it('lo que no se reconoce no se reintenta', () => {
    expect(isRetryableError(new Error('boom'))).toBe(false);
    expect(isRetryableError(undefined)).toBe(false);
  });
});

describe('shouldRetry', () => {
  it('reintenta lo pasajero hasta el tope y luego para', () => {
    const error = new AppError('network');
    expect(MAX_QUERY_RETRIES).toBe(2);
    expect(shouldRetry(0, error)).toBe(true);
    expect(shouldRetry(1, error)).toBe(true);
    expect(shouldRetry(2, error)).toBe(false);
  });

  it('nunca reintenta lo que no es pasajero', () => {
    expect(shouldRetry(0, new AppError('forbidden'))).toBe(false);
  });
});

describe('createRetryDelay', () => {
  it('espera entre la mitad y el total de un tiempo que se duplica en cada intento', () => {
    const lowest = createRetryDelay(() => 0);
    const highest = createRetryDelay(() => 1);
    expect([0, 1, 2, 3].map(lowest)).toEqual([500, 1000, 2000, 4000]);
    expect([0, 1, 2, 3].map(highest)).toEqual([1000, 2000, 4000, 8000]);
  });

  it('tiene un tope de 30 s', () => {
    const highest = createRetryDelay(() => 1);
    expect(highest(10)).toBe(30_000);
    expect(highest(50)).toBe(30_000);
  });

  it('se puede pasar a TanStack Query, que lo llama con (intento, error)', () => {
    const delay = createRetryDelay(() => 0.5) as (...args: unknown[]) => number;
    expect(delay(1, new Error('x'))).toBe(1500);
  });
});
