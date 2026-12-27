import { onlineManager, useQuery, type QueryClient } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { AppError } from '@/core/errors';

import { createQueryClient } from '../query-client';
import { queryFailureCode } from '../query-failure';
import { QueryTestProvider } from '../test-utils';
import { useRetryRead } from '../use-retry-read';

/** El cliente REAL de la app: lo que se prueba depende de su `offlineFirst` y de su política de reintentos. */
let client: QueryClient;
let read: jest.Mock<Promise<string>, []>;
let other: jest.Mock<Promise<string>, []>;

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryTestProvider client={client}>{children}</QueryTestProvider>
);

function useProbe() {
  const query = useQuery({ queryKey: ['probe', 'user', 'mine'], queryFn: read });
  const another = useQuery({ queryKey: ['probe', 'user', 'other'], queryFn: other });
  // Lo que se lee al pintar es de lo que `useQuery` avisa: como una pantalla, que mira el estado de su consulta.
  const { data, fetchStatus, isError, error, refetch } = query;
  return {
    query: { data, fetchStatus, isError, error, refetch } as typeof query,
    another: { data: another.data, refetch: another.refetch },
    retry: useRetryRead(),
  };
}

const offline = () => Promise.reject(new AppError('network'));

/** Deja correr el tiempo de los reintentos (1–2 s): sin red, la lectura queda en pausa tras el primero. */
const settle = () => act(() => jest.advanceTimersByTimeAsync(10_000));

beforeEach(() => {
  jest.useFakeTimers();
  client = createQueryClient();
  read = jest.fn<Promise<string>, []>().mockResolvedValue('uno');
  other = jest.fn<Promise<string>, []>().mockResolvedValue('otra');
});

afterEach(() => {
  client.clear();
  onlineManager.setOnline(true);
  jest.useRealTimers();
});

describe('sin red', () => {
  beforeEach(() => {
    onlineManager.setOnline(false);
    read.mockImplementation(offline);
  });

  async function mountWaiting() {
    const { result } = await renderHook(() => useProbe(), { wrapper });
    await settle();
    expect(result.current.query.fetchStatus).toBe('paused');
    expect(queryFailureCode(result.current.query)).toBe('network');
    return result;
  }

  it('volver a pedir la lectura en pausa con `refetch` no hace nada: por eso existe este hook', async () => {
    const result = await mountWaiting();
    const reads = read.mock.calls.length;

    await act(async () => {
      void result.current.query.refetch();
      await jest.advanceTimersByTimeAsync(10_000);
    });

    expect(read.mock.calls.length).toBe(reads);
  });

  it('lo intenta de verdad: mientras, está leyendo, y si sigue sin red vuelve a decirlo', async () => {
    const result = await mountWaiting();
    const reads = read.mock.calls.length;

    await act(async () => {
      void result.current.retry(result.current.query.refetch);
      await jest.advanceTimersByTimeAsync(0);
    });
    expect(read.mock.calls.length).toBe(reads + 1);
    expect(result.current.query.fetchStatus).toBe('fetching');
    expect(queryFailureCode(result.current.query)).toBeNull();

    await settle();
    expect(queryFailureCode(result.current.query)).toBe('network');
  });

  it('si el sistema se equivoca y sí hay red, la lectura llega', async () => {
    const result = await mountWaiting();
    read.mockResolvedValue('uno');

    await act(async () => {
      void result.current.retry(result.current.query.refetch);
      await jest.advanceTimersByTimeAsync(0);
    });

    expect(result.current.query.data).toBe('uno');
  });

  it('tras reintentar, la lectura sigue reanudándose sola cuando vuelve la red', async () => {
    const result = await mountWaiting();
    await act(async () => {
      void result.current.retry(result.current.query.refetch);
      await jest.advanceTimersByTimeAsync(10_000);
    });
    read.mockResolvedValue('uno');

    await act(async () => {
      onlineManager.setOnline(true);
      await jest.advanceTimersByTimeAsync(0);
    });

    expect(result.current.query.data).toBe('uno');
  });

  it('no toca una lectura en pausa que ninguna pantalla está mirando', async () => {
    const result = await mountWaiting();
    const hidden = ['probe', 'user', 'hidden'];
    await act(async () => {
      void client.prefetchQuery({ queryKey: hidden, queryFn: offline });
      await jest.advanceTimersByTimeAsync(10_000);
    });
    expect(client.getQueryState(hidden)?.fetchStatus).toBe('paused');

    await act(async () => {
      void result.current.retry(result.current.query.refetch);
      await jest.advanceTimersByTimeAsync(0);
    });

    expect(client.getQueryState(hidden)?.fetchStatus).toBe('paused');
  });

  it('una relectura en pausa (con datos) también se vuelve a intentar', async () => {
    read.mockResolvedValue('uno');
    const { result } = await renderHook(() => useProbe(), { wrapper });
    await settle();
    expect(result.current.query.data).toBe('uno');
    read.mockImplementation(offline);
    await act(async () => {
      void client.invalidateQueries({ queryKey: ['probe', 'user', 'mine'] });
      await jest.advanceTimersByTimeAsync(10_000);
    });
    expect(result.current.query.fetchStatus).toBe('paused');
    read.mockResolvedValue('dos');

    await act(async () => {
      void result.current.retry(result.current.another.refetch);
      await jest.advanceTimersByTimeAsync(0);
    });

    expect(result.current.query.data).toBe('dos');
  });
});

describe('con varias lecturas a la vista', () => {
  it('repite TODAS las que fallaron, cada una una sola vez', async () => {
    read.mockRejectedValue(new AppError('forbidden'));
    other.mockRejectedValue(new AppError('forbidden'));
    const { result } = await renderHook(() => useProbe(), { wrapper });
    await settle();
    read.mockClear().mockResolvedValue('uno');
    other.mockClear().mockResolvedValue('otra');

    await act(async () => {
      void result.current.retry(result.current.query.refetch);
      await jest.advanceTimersByTimeAsync(0);
    });

    expect(result.current.query.data).toBe('uno');
    expect(result.current.another.data).toBe('otra');
    expect(read).toHaveBeenCalledTimes(1);
    expect(other).toHaveBeenCalledTimes(1);
  });

  it('una relectura fallida (con datos) se repite una sola vez, no dos', async () => {
    const { result } = await renderHook(() => useProbe(), { wrapper });
    await settle();
    read.mockRejectedValue(new AppError('forbidden'));
    await act(async () => {
      await result.current.query.refetch();
      await jest.advanceTimersByTimeAsync(0);
    });
    expect(result.current.query.isError).toBe(true);
    read.mockClear().mockResolvedValue('dos');

    await act(async () => {
      void result.current.retry(result.current.query.refetch);
      await jest.advanceTimersByTimeAsync(0);
    });

    expect(result.current.query.data).toBe('dos');
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('la que se leyó bien no se vuelve a pedir', async () => {
    read.mockRejectedValue(new AppError('forbidden'));
    const { result } = await renderHook(() => useProbe(), { wrapper });
    await settle();
    expect(result.current.another.data).toBe('otra');
    other.mockClear();

    await act(async () => {
      void result.current.retry(result.current.query.refetch);
      await jest.advanceTimersByTimeAsync(0);
    });

    expect(other).not.toHaveBeenCalled();
  });

  it('una que ya se está leyendo no se corta ni se pide otra vez', async () => {
    read.mockRejectedValue(new AppError('forbidden'));
    other.mockImplementation(() => new Promise(() => undefined));
    const { result } = await renderHook(() => useProbe(), { wrapper });
    await settle();
    other.mockClear();

    await act(async () => {
      void result.current.retry(result.current.query.refetch);
      await jest.advanceTimersByTimeAsync(0);
    });

    expect(other).not.toHaveBeenCalled();
  });

  it('una fallida que ya nadie enseña no se pide', async () => {
    const forgotten = jest.fn<Promise<string>, []>().mockRejectedValue(new AppError('forbidden'));
    await client
      .fetchQuery({ queryKey: ['probe', 'user', 'forgotten'], queryFn: forgotten })
      .catch(() => undefined);
    const { result } = await renderHook(() => useProbe(), { wrapper });
    await settle();
    forgotten.mockClear();

    await act(async () => {
      void result.current.retry(result.current.query.refetch);
      await jest.advanceTimersByTimeAsync(0);
    });

    expect(forgotten).not.toHaveBeenCalled();
  });
});

it('vuelve a pedir la lectura que se le da aunque no constara como fallida', async () => {
  const { result } = await renderHook(() => useProbe(), { wrapper });
  await settle();
  read.mockClear();

  await act(async () => {
    void result.current.retry(result.current.query.refetch);
    await jest.advanceTimersByTimeAsync(0);
  });

  expect(read).toHaveBeenCalledTimes(1);
});

it('da siempre la misma función: se puede poner en las dependencias de un efecto', async () => {
  const { result, rerender } = await renderHook(() => useProbe(), { wrapper });
  await waitFor(() => {
    expect(result.current.query.data).toBe('uno');
  });
  const first = result.current.retry;

  await rerender({});

  expect(result.current.retry).toBe(first);
});

it('no corta una lectura que falló antes y ya se está repitiendo', async () => {
  const { result } = await renderHook(() => useProbe(), { wrapper });
  await settle();
  read.mockRejectedValue(new AppError('forbidden'));
  await act(async () => {
    await result.current.query.refetch();
    await jest.advanceTimersByTimeAsync(0);
  });
  expect(result.current.query.isError).toBe(true);
  read.mockReturnValue(new Promise(() => undefined));
  await act(async () => {
    void result.current.query.refetch();
    await jest.advanceTimersByTimeAsync(0);
  });
  const reads = read.mock.calls.length;

  await act(async () => {
    void result.current.retry(result.current.another.refetch);
    await jest.advanceTimersByTimeAsync(0);
  });

  expect(read.mock.calls.length).toBe(reads);
});
