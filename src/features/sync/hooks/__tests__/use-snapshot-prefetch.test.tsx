import { onlineManager, type QueryClient } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { AppState, type AppStateStatus } from 'react-native';

import { AppError } from '@/core/errors';
import { addLogSink, resetLogSinks, type LogRecord } from '@/core/logging';
import { createTestQueryClient, QueryTestProvider } from '@/core/query/test-utils';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';

import { SNAPSHOT_MIN_INTERVAL_MS } from '../../domain/snapshot';
import { prefetchSnapshot, type SnapshotPrefetchResult } from '../prefetch-snapshot';
import { useSnapshotPrefetch } from '../use-snapshot-prefetch';

jest.mock('../prefetch-snapshot', () => ({
  ...jest.requireActual<object>('../prefetch-snapshot'),
  prefetchSnapshot: jest.fn(),
}));

const mockPrefetch = jest.mocked(prefetchSnapshot);

const DONE: SnapshotPrefetchResult = {
  plans: [],
  days: 15,
  recordsSkipped: false,
  complete: true,
  cancelled: false,
};

const records: LogRecord[] = [];
let client: QueryClient;

/** Intercepta los avisos de cambio de estado de la app: `emit` los lanza y `removed` cuenta las bajas. */
function captureAppState() {
  const handlers: ((status: AppStateStatus) => void)[] = [];
  const removed = jest.fn();
  jest.spyOn(AppState, 'addEventListener').mockImplementation((type, handler) => {
    if (type === 'change') {
      handlers.push(handler);
    }
    return {
      // Como el de verdad: tras `remove` el aviso ya no llega a ese manejador.
      remove: () => {
        removed();
        const index = handlers.indexOf(handler);
        if (index >= 0) {
          handlers.splice(index, 1);
        }
      },
    };
  });
  return {
    removed,
    emit: (status: AppStateStatus) => {
      handlers.forEach((handler) => {
        handler(status);
      });
    },
  };
}

function wrapper({ children }: { children: ReactNode }) {
  return <QueryTestProvider client={client}>{children}</QueryTestProvider>;
}

const signIn = (userId: string) =>
  act(() => {
    useSessionStore.getState().applySession(fakeAuthSession(userId));
  });
const signOut = () =>
  act(() => {
    useSessionStore.getState().applySession(null);
  });

/** Deja pasar el tiempo (y lo que tarden las promesas) dentro de `act`. */
const advance = (ms: number) =>
  act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });

/** Un aviso de la red (`onlineManager` solo avisa si el estado cambia: se pasa por offline antes). */
const goOnline = async () => {
  await act(async () => {
    onlineManager.setOnline(false);
    onlineManager.setOnline(true);
    await Promise.resolve();
  });
};

beforeEach(() => {
  jest.useFakeTimers();
  client = createTestQueryClient();
  records.length = 0;
  resetLogSinks();
  addLogSink((record) => records.push(record));
  mockPrefetch.mockReset().mockResolvedValue(DONE);
  useSessionStore.setState(LOADING_SESSION);
});

afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
  client.clear();
  resetLogSinks();
  onlineManager.setOnline(true);
});

describe('useSnapshotPrefetch · al montarse', () => {
  it('con sesión pide el snapshot de la cuenta una vez, sin esperar', async () => {
    captureAppState();
    await signIn('cli-1');

    await renderHook(() => useSnapshotPrefetch(), { wrapper });
    await advance(0);

    expect(mockPrefetch).toHaveBeenCalledTimes(1);
    expect(mockPrefetch).toHaveBeenCalledWith(client, 'cli-1', {
      isCancelled: expect.any(Function) as unknown,
    });
  });

  it('sin sesión no pide nada, y al iniciarla sí', async () => {
    captureAppState();

    await renderHook(() => useSnapshotPrefetch(), { wrapper });
    await advance(0);
    expect(mockPrefetch).not.toHaveBeenCalled();

    await signIn('cli-1');
    await advance(0);

    expect(mockPrefetch).toHaveBeenCalledTimes(1);
    expect(mockPrefetch.mock.calls[0]?.[1]).toBe('cli-1');
  });

  it('registra lo leído sin datos de la persona: solo cuántos días se sembraron', async () => {
    captureAppState();
    await signIn('cli-1');

    await renderHook(() => useSnapshotPrefetch(), { wrapper });
    await advance(0);

    expect(records.map((record) => [record.level, record.event, record.fields])).toEqual([
      ['debug', 'snapshot.refreshed', { count: 15 }],
    ]);
  });
});

describe('useSnapshotPrefetch · volver a primer plano', () => {
  it('pide otra vez al volver a primer plano pasado el intervalo mínimo', async () => {
    const appState = captureAppState();
    await signIn('cli-1');
    await renderHook(() => useSnapshotPrefetch(), { wrapper });
    await advance(0);

    await advance(SNAPSHOT_MIN_INTERVAL_MS);
    await act(async () => {
      appState.emit('active');
      await Promise.resolve();
    });

    expect(mockPrefetch).toHaveBeenCalledTimes(2);
  });

  it('no pide antes de que pase el intervalo mínimo (avisos seguidos)', async () => {
    const appState = captureAppState();
    await signIn('cli-1');
    await renderHook(() => useSnapshotPrefetch(), { wrapper });
    await advance(0);

    await advance(SNAPSHOT_MIN_INTERVAL_MS - 1);
    await act(async () => {
      appState.emit('active');
      appState.emit('active');
      await Promise.resolve();
    });

    expect(mockPrefetch).toHaveBeenCalledTimes(1);
  });

  it('al irse a segundo plano o quedar inactiva no pide nada', async () => {
    const appState = captureAppState();
    await signIn('cli-1');
    await renderHook(() => useSnapshotPrefetch(), { wrapper });
    await advance(SNAPSHOT_MIN_INTERVAL_MS * 2);

    await act(async () => {
      appState.emit('background');
      appState.emit('inactive');
      await Promise.resolve();
    });

    expect(mockPrefetch).toHaveBeenCalledTimes(1);
  });
});

describe('useSnapshotPrefetch · volver la red', () => {
  it('pide otra vez cuando vuelve la red, pasado el intervalo mínimo', async () => {
    captureAppState();
    await signIn('cli-1');
    await renderHook(() => useSnapshotPrefetch(), { wrapper });
    await advance(SNAPSHOT_MIN_INTERVAL_MS);

    await goOnline();

    expect(mockPrefetch).toHaveBeenCalledTimes(2);
  });

  it('quedarse sin red no pide nada', async () => {
    captureAppState();
    await signIn('cli-1');
    await renderHook(() => useSnapshotPrefetch(), { wrapper });
    await advance(SNAPSHOT_MIN_INTERVAL_MS);

    await act(async () => {
      onlineManager.setOnline(false);
      await Promise.resolve();
    });

    expect(mockPrefetch).toHaveBeenCalledTimes(1);
  });

  it('si el primer intento falló por falta de red, la red de vuelta repite SIN esperar el intervalo', async () => {
    captureAppState();
    mockPrefetch.mockRejectedValueOnce(new AppError('network'));
    await signIn('cli-1');
    await renderHook(() => useSnapshotPrefetch(), { wrapper });
    await advance(0);
    expect(mockPrefetch).toHaveBeenCalledTimes(1);

    await goOnline();

    expect(mockPrefetch).toHaveBeenCalledTimes(2);
    expect(records.map((record) => [record.level, record.event])).toEqual([
      ['debug', 'snapshot.offline'],
      ['debug', 'snapshot.refreshed'],
    ]);
  });

  it('un fallo que no es de red NO salta el intervalo (no se martillea al servidor) y se registra', async () => {
    const appState = captureAppState();
    mockPrefetch.mockRejectedValueOnce(new AppError('server'));
    await signIn('cli-1');
    await renderHook(() => useSnapshotPrefetch(), { wrapper });
    await advance(0);

    await act(async () => {
      appState.emit('active');
      await Promise.resolve();
    });

    expect(mockPrefetch).toHaveBeenCalledTimes(1);
    expect(records.map((record) => [record.level, record.event])).toEqual([
      ['warn', 'snapshot.failed'],
    ]);
    expect(records[0]?.fields).toMatchObject({ code: 'server' });

    await advance(SNAPSHOT_MIN_INTERVAL_MS);
    await act(async () => {
      appState.emit('active');
      await Promise.resolve();
    });
    expect(mockPrefetch).toHaveBeenCalledTimes(2);
  });
});

describe('useSnapshotPrefetch · una petición a la vez', () => {
  it('un aviso con otra petición en curso se descarta; al terminar, el siguiente sí pide', async () => {
    const appState = captureAppState();
    let finish: (result: SnapshotPrefetchResult) => void = () => undefined;
    mockPrefetch.mockReturnValueOnce(
      new Promise<SnapshotPrefetchResult>((resolve) => {
        finish = resolve;
      }),
    );
    await signIn('cli-1');
    await renderHook(() => useSnapshotPrefetch(), { wrapper });
    await advance(SNAPSHOT_MIN_INTERVAL_MS * 2);

    await act(async () => {
      appState.emit('active');
      await Promise.resolve();
    });
    expect(mockPrefetch).toHaveBeenCalledTimes(1);

    await act(async () => {
      finish(DONE);
      await Promise.resolve();
    });
    await advance(SNAPSHOT_MIN_INTERVAL_MS);
    await act(async () => {
      appState.emit('active');
      await Promise.resolve();
    });

    expect(mockPrefetch).toHaveBeenCalledTimes(2);
  });
});

describe('useSnapshotPrefetch · al irse la cuenta o desmontarse', () => {
  it('al desmontarse marca la petición como cancelada y suelta los avisos de la app y de la red', async () => {
    const appState = captureAppState();
    await signIn('cli-1');
    const view = await renderHook(() => useSnapshotPrefetch(), { wrapper });
    await advance(0);
    const options = mockPrefetch.mock.calls[0]?.[2];
    expect(options?.isCancelled?.()).toBe(false);

    await view.unmount();

    expect(options?.isCancelled?.()).toBe(true);
    expect(appState.removed).toHaveBeenCalledTimes(1);

    await advance(SNAPSHOT_MIN_INTERVAL_MS);
    await goOnline();
    appState.emit('active');
    expect(mockPrefetch).toHaveBeenCalledTimes(1);
  });

  it('al cerrar sesión cancela la petición de esa cuenta y no pide más', async () => {
    const appState = captureAppState();
    await signIn('cli-1');
    await renderHook(() => useSnapshotPrefetch(), { wrapper });
    await advance(0);
    const options = mockPrefetch.mock.calls[0]?.[2];

    await signOut();
    await advance(SNAPSHOT_MIN_INTERVAL_MS);
    await act(async () => {
      appState.emit('active');
      await Promise.resolve();
    });

    expect(options?.isCancelled?.()).toBe(true);
    expect(mockPrefetch).toHaveBeenCalledTimes(1);
  });

  it('al cambiar de cuenta cancela la de antes y pide enseguida la de ahora, sin esperar el intervalo', async () => {
    captureAppState();
    await signIn('cli-1');
    await renderHook(() => useSnapshotPrefetch(), { wrapper });
    await advance(0);
    const first = mockPrefetch.mock.calls[0]?.[2];

    await signIn('cli-2');
    await advance(0);

    expect(first?.isCancelled?.()).toBe(true);
    expect(mockPrefetch).toHaveBeenCalledTimes(2);
    expect(mockPrefetch.mock.calls[1]?.[1]).toBe('cli-2');
  });

  it('una petición que termina después de irse la cuenta no deja registros ni vuelve a empezar', async () => {
    const appState = captureAppState();
    let finish: (result: SnapshotPrefetchResult) => void = () => undefined;
    mockPrefetch.mockReturnValueOnce(
      new Promise<SnapshotPrefetchResult>((resolve) => {
        finish = resolve;
      }),
    );
    await signIn('cli-1');
    await renderHook(() => useSnapshotPrefetch(), { wrapper });
    await advance(0);

    await signOut();
    await act(async () => {
      finish({ ...DONE, cancelled: true });
      await Promise.resolve();
    });
    await advance(SNAPSHOT_MIN_INTERVAL_MS);
    await act(async () => {
      appState.emit('active');
      await Promise.resolve();
    });

    expect(mockPrefetch).toHaveBeenCalledTimes(1);
    expect(records).toEqual([]);
  });
});
