import type { QueryClient } from '@tanstack/react-query';

import { AppError, retryDelay, shouldRetry } from '@/core/errors';

import { createQueryClient } from '../query-client';

let client: QueryClient;

beforeEach(() => {
  client = createQueryClient();
});

afterEach(() => {
  client.clear();
});

/** Lanza una consulta con la política por defecto de la app, sin esperas reales entre intentos. */
function fetchWithAppPolicy(queryFn: () => Promise<unknown>) {
  return client.fetchQuery({ queryKey: ['prueba'], queryFn, retryDelay: 0 });
}

describe('createQueryClient', () => {
  it('usa la política de reintentos de los errores', () => {
    const { queries, mutations } = client.getDefaultOptions();
    expect(queries?.retry).toBe(shouldRetry);
    expect(queries?.retryDelay).toBe(retryDelay);
    expect(queries?.refetchOnWindowFocus).toBe(false);
    expect(mutations?.retry).toBeUndefined();
  });

  it('reintenta un fallo de red hasta que sale bien', async () => {
    const queryFn = jest
      .fn<Promise<string>, []>()
      .mockRejectedValueOnce(new AppError('network'))
      .mockRejectedValueOnce(new AppError('server'))
      .mockResolvedValue('hecho');

    await expect(fetchWithAppPolicy(queryFn)).resolves.toBe('hecho');
    expect(queryFn).toHaveBeenCalledTimes(3);
  });

  it('para tras dos reintentos y devuelve el último error', async () => {
    const queryFn = jest.fn<Promise<string>, []>().mockRejectedValue(new AppError('network'));

    await expect(fetchWithAppPolicy(queryFn)).rejects.toMatchObject({ code: 'network' });
    expect(queryFn).toHaveBeenCalledTimes(3);
  });

  it.each(['forbidden', 'auth', 'conflict', 'validation', 'rate_limited', 'unknown'] as const)(
    'no reintenta un error «%s»',
    async (code) => {
      const queryFn = jest.fn<Promise<string>, []>().mockRejectedValue(new AppError(code));

      await expect(fetchWithAppPolicy(queryFn)).rejects.toMatchObject({ code });
      expect(queryFn).toHaveBeenCalledTimes(1);
    },
  );

  it('reconoce un fallo de red que no es un AppError (un `fetch` roto)', async () => {
    const queryFn = jest
      .fn<Promise<string>, []>()
      .mockRejectedValueOnce(new TypeError('Network request failed'))
      .mockResolvedValue('hecho');

    await expect(fetchWithAppPolicy(queryFn)).resolves.toBe('hecho');
    expect(queryFn).toHaveBeenCalledTimes(2);
  });
});
