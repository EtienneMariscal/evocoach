import { onlineManager, useQuery, type QueryClient } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { AppError } from '@/core/errors';
import { createQueryClient } from '@/core/query';
import { QueryTestProvider } from '@/core/query/test-utils';

import { useToastStore } from '../toast-store';
import { usePullToRefresh } from '../use-pull-to-refresh';

/** El cliente REAL de la app: la pausa sin red es suya. */
let client: QueryClient;
let read: jest.Mock<Promise<string>, []>;

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryTestProvider client={client}>{children}</QueryTestProvider>
);

function useProbe() {
  const query = useQuery({ queryKey: ['probe', 'user', 'list'], queryFn: read });
  return { data: query.data, fetchStatus: query.fetchStatus, onRefresh: usePullToRefresh(query) };
}

const NETWORK = new AppError('network').userMessageKey;
const toast = () => useToastStore.getState().toast;
/** Más que los reintentos de una lectura (1–3 s). */
const run = (action?: () => void) =>
  act(async () => {
    action?.();
    await jest.advanceTimersByTimeAsync(10_000);
  });

async function mountWithData() {
  const { result } = await renderHook(() => useProbe(), { wrapper });
  await run();
  expect(result.current.data).toBe('uno');
  return result;
}

const goOffline = () => {
  onlineManager.setOnline(false);
  read.mockRejectedValue(new AppError('network'));
};

beforeEach(() => {
  jest.useFakeTimers();
  client = createQueryClient();
  read = jest.fn<Promise<string>, []>().mockResolvedValue('uno');
  useToastStore.setState({ toast: null });
});

afterEach(() => {
  client.clear();
  onlineManager.setOnline(true);
  jest.useRealTimers();
});

it('con red vuelve a leer y no avisa de nada', async () => {
  const result = await mountWithData();
  read.mockResolvedValue('dos');

  await run(() => {
    result.current.onRefresh();
  });

  expect(result.current.data).toBe('dos');
  expect(toast()).toBeNull();
});

it('sin red lo dice, con «Reintentar», y deja lo que había', async () => {
  const result = await mountWithData();
  goOffline();

  await run(() => {
    result.current.onRefresh();
  });

  expect(result.current.data).toBe('uno');
  expect(result.current.fetchStatus).toBe('paused');
  expect(toast()?.messageKey).toBe(NETWORK);
  expect(toast()?.onRetry).toBeDefined();
});

it('cada vez que se tira sin red se vuelve a decir, también desde «Reintentar»', async () => {
  const result = await mountWithData();
  goOffline();
  await run(() => {
    result.current.onRefresh();
  });
  const retry = toast()?.onRetry;
  useToastStore.setState({ toast: null });

  await run(retry);
  expect(toast()?.messageKey).toBe(NETWORK);
  useToastStore.setState({ toast: null });

  await run(() => {
    result.current.onRefresh();
  });
  expect(toast()?.messageKey).toBe(NETWORK);
});

it('una relectura en segundo plano sin red no avisa: nadie la pidió', async () => {
  const result = await mountWithData();
  goOffline();

  await run(() => {
    void client.invalidateQueries({ queryKey: ['probe'] });
  });

  expect(result.current.fetchStatus).toBe('paused');
  expect(toast()).toBeNull();
});

it('haber tirado antes con red no hace que avise una relectura posterior en segundo plano', async () => {
  const result = await mountWithData();
  await run(() => {
    result.current.onRefresh();
  });
  goOffline();

  await run(() => {
    void client.invalidateQueries({ queryKey: ['probe'] });
  });

  expect(result.current.fetchStatus).toBe('paused');
  expect(toast()).toBeNull();
});

it('sin datos no avisa: el «sin red» ya se ve en el sitio de la lista', async () => {
  goOffline();
  const { result } = await renderHook(() => useProbe(), { wrapper });
  await run();
  const reads = read.mock.calls.length;

  await run(() => {
    result.current.onRefresh();
  });

  expect(read.mock.calls.length).toBeGreaterThan(reads);
  expect(result.current.fetchStatus).toBe('paused');
  expect(toast()).toBeNull();
});

it('mientras se está leyendo todavía no dice nada', async () => {
  const result = await mountWithData();
  read.mockReturnValue(new Promise(() => undefined));

  await run(() => {
    result.current.onRefresh();
  });

  expect(result.current.fetchStatus).toBe('fetching');
  expect(toast()).toBeNull();
});

it('un gesto avisa una sola vez, aunque la red vaya y venga mientras se repite', async () => {
  const result = await mountWithData();
  goOffline();
  await run(() => {
    result.current.onRefresh();
  });
  expect(toast()?.messageKey).toBe(NETWORK);
  useToastStore.setState({ toast: null });
  const reads = read.mock.calls.length;

  await act(async () => {
    onlineManager.setOnline(true);
    await jest.advanceTimersByTimeAsync(0);
    onlineManager.setOnline(false);
    await jest.advanceTimersByTimeAsync(10_000);
  });

  expect(read.mock.calls.length).toBeGreaterThan(reads);
  expect(result.current.fetchStatus).toBe('paused');
  expect(toast()).toBeNull();
});
