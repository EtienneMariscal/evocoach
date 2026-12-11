import { MutationObserver, onlineManager, type QueryClient } from '@tanstack/react-query';

import { AppError, retryDelay, shouldRetry } from '@/core/errors';
import { addLogSink, resetLogSinks, type LogRecord } from '@/core/logging';

import { QUERY_CACHE_MAX_AGE_MS } from '../query-cache-persistence';
import { createQueryClient } from '../query-client';

let client: QueryClient;
const records: LogRecord[] = [];

beforeEach(() => {
  client = createQueryClient();
  records.length = 0;
  resetLogSinks();
  addLogSink((record) => records.push(record));
  onlineManager.setOnline(true);
});

afterEach(() => {
  client.clear();
  onlineManager.setOnline(true);
  resetLogSinks();
});

const KEY = ['prueba'] as const;

/** Lanza una consulta con la política por defecto de la app, sin esperas reales entre intentos. */
function fetchWithAppPolicy(queryFn: () => Promise<unknown>) {
  return client.fetchQuery({ queryKey: KEY, queryFn, retryDelay: 0 });
}

/** Espera (con el reloj real) a que se cumpla una condición. */
async function until(condition: () => boolean): Promise<void> {
  for (let attempt = 0; attempt < 100 && !condition(); attempt += 1) {
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  }
  expect(condition()).toBe(true);
}

describe('createQueryClient', () => {
  it('usa la política de reintentos de los errores', () => {
    const { queries, mutations } = client.getDefaultOptions();
    expect(queries?.retry).toBe(shouldRetry);
    expect(queries?.retryDelay).toBe(retryDelay);
    expect(queries?.refetchOnWindowFocus).toBe(false);
    expect(mutations?.retry).toBeUndefined();
  });

  it('las consultas prueban una vez aunque no haya red; las escrituras no esperan a que vuelva', () => {
    const { queries, mutations } = client.getDefaultOptions();
    expect(queries?.networkMode).toBe('offlineFirst');
    expect(mutations?.networkMode).toBe('always');
  });

  it('las consultas siguen en memoria sin observadores tanto como la caché persistida (T6.7), no los 5 minutos de siempre', () => {
    const { queries } = client.getDefaultOptions();
    expect(queries?.gcTime).toBe(QUERY_CACHE_MAX_AGE_MS);
    expect(queries?.gcTime).toBeGreaterThan(5 * 60 * 1000);
  });

  it('una consulta restaurada del disco que nadie mira no se borra de la memoria al cabo de unos minutos', async () => {
    jest.useFakeTimers();
    try {
      client.setQueryData(['today', 'u-1', 'plan'], 'del disco');
      await jest.advanceTimersByTimeAsync(60 * 60 * 1000);
      expect(client.getQueryData(['today', 'u-1', 'plan'])).toBe('del disco');
    } finally {
      jest.useRealTimers();
    }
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

describe('sin red', () => {
  // `QueryClientProvider` monta el cliente (se suscribe al `onlineManager` y reanuda lo pausado); aquí se hace a mano.
  beforeEach(() => {
    client.mount();
  });

  afterEach(() => {
    client.unmount();
  });

  it('la consulta hace su primer intento, se pausa y sigue sola cuando vuelve la red', async () => {
    onlineManager.setOnline(false);
    const queryFn = jest
      .fn<Promise<string>, []>()
      .mockRejectedValueOnce(new AppError('network'))
      .mockResolvedValue('hecho');

    const pending = fetchWithAppPolicy(queryFn);
    await until(() => client.getQueryState(KEY)?.fetchStatus === 'paused');

    expect(queryFn).toHaveBeenCalledTimes(1);
    expect(client.getQueryState(KEY)?.status).toBe('pending');

    onlineManager.setOnline(true);

    await expect(pending).resolves.toBe('hecho');
    expect(queryFn).toHaveBeenCalledTimes(2);
    expect(client.getQueryState(KEY)?.fetchStatus).toBe('idle');
  });

  it('una escritura sin red se intenta y falla enseguida: no se queda esperando', async () => {
    onlineManager.setOnline(false);
    const mutationFn = jest.fn<Promise<string>, []>().mockRejectedValue(new AppError('network'));
    const mutation = new MutationObserver(client, { mutationFn });

    await expect(mutation.mutate()).rejects.toMatchObject({ code: 'network' });
    expect(mutationFn).toHaveBeenCalledTimes(1);
  });
});

describe('registro de fallos', () => {
  it('un fallo definitivo se registra UNA vez, no por cada intento', async () => {
    const queryFn = jest.fn<Promise<string>, []>().mockRejectedValue(new AppError('server'));

    await expect(fetchWithAppPolicy(queryFn)).rejects.toMatchObject({ code: 'server' });

    expect(queryFn).toHaveBeenCalledTimes(3);
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ level: 'error', event: 'query.failed' });
  });

  it('una consulta que sale bien, o que sale bien al reintentar, no deja registro', async () => {
    const queryFn = jest
      .fn<Promise<string>, []>()
      .mockRejectedValueOnce(new AppError('network'))
      .mockResolvedValue('hecho');

    await fetchWithAppPolicy(queryFn);

    expect(records).toHaveLength(0);
  });

  it('la clave de la consulta nunca llega al registro (puede llevar identificadores)', async () => {
    await expect(
      client.fetchQuery({
        queryKey: ['plans', 'u-1234', 'active'],
        queryFn: () => Promise.reject(new AppError('forbidden')),
      }),
    ).rejects.toMatchObject({ code: 'forbidden' });

    expect(records).toHaveLength(1);
    expect(JSON.stringify(records)).not.toMatch(/u-1234/u);
  });
});
