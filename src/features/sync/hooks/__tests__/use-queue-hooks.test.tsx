import type { QueryClient } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { addLogSink, resetLogSinks, type LogRecord } from '@/core/logging';
import { setActiveSyncSession, type SyncPhase, type SyncSession } from '@/core/offline';
import { createTestQueryClient, QueryTestProvider } from '@/core/query/test-utils';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';
import { failureOf } from '@/testing/outbox-fixtures';
import { startTestSyncSession, type TestSyncSession } from '@/testing/test-sync-session';

import { useCheckinWaiting } from '../use-checkin-waiting';
import { useQueueEntries } from '../use-queue-entries';
import { useSyncStatus } from '../use-sync-status';

const forbidden = failureOf('forbidden', { code: '42501', status: 403 });

/** La cola ordena por la hora en que se guardó cada fila (en milisegundos): una pausa evita el empate cuando importa el orden. */
const nextMillisecond = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 5));

let client: QueryClient;
const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryTestProvider client={client}>{children}</QueryTestProvider>
);

const started: TestSyncSession[] = [];
async function newSession(
  userId = 'cli-1',
  refresh?: () => Promise<'renewed' | 'expired' | 'offline'>,
) {
  const test = await startTestSyncSession({
    userId,
    ...(refresh === undefined ? null : { refresh }),
  });
  started.push(test);
  return test;
}

const records: LogRecord[] = [];
beforeEach(() => {
  client = createTestQueryClient();
  useSessionStore.setState(LOADING_SESSION);
  useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
  records.length = 0;
  addLogSink((record) => records.push(record));
});
afterEach(async () => {
  resetLogSinks();
  setActiveSyncSession(null);
  await Promise.all(started.splice(0).map((test) => test.session.stop().catch(() => undefined)));
});

describe('useSyncStatus', () => {
  it('sin sesión de sincronización no se sabe nada: null', async () => {
    const { result } = await renderHook(() => useSyncStatus().status, { wrapper });
    expect(result.current).toBeNull();
  });

  it('con la sesión abierta y la cola vacía, está al día', async () => {
    const test = await newSession();
    const { result } = await renderHook(() => useSyncStatus().status, { wrapper });
    await act(async () => {
      setActiveSyncSession(test.session);
    });
    await waitFor(() => {
      expect(result.current).toEqual({ kind: 'synced', unsent: 0, failed: 0 });
    });
  });

  it('si la sesión ya estaba abierta al montarse, lo lee enseguida', async () => {
    const test = await newSession();
    setActiveSyncSession(test.session);
    const { result } = await renderHook(() => useSyncStatus().status, { wrapper });
    await waitFor(() => {
      expect(result.current?.kind).toBe('synced');
    });
  });

  it('sin red: una escritura guardada queda «en espera» y al volver la red se sincroniza', async () => {
    const test = await newSession();
    setActiveSyncSession(test.session);
    test.send.mockRejectedValue(failureOf('network'));
    const { result } = await renderHook(() => useSyncStatus().status, { wrapper });

    await act(async () => {
      await test.session.enqueue(test.input('a'));
    });
    await waitFor(() => {
      expect(result.current).toEqual({ kind: 'waiting', unsent: 1, failed: 0 });
    });

    test.send.mockResolvedValue(undefined);
    await act(async () => {
      test.sources.online(true);
    });
    await waitFor(() => {
      expect(result.current).toEqual({ kind: 'synced', unsent: 0, failed: 0 });
    });
  });

  it('un fallo del servidor que se reintenta deja la escritura «pendiente»', async () => {
    const test = await newSession();
    setActiveSyncSession(test.session);
    test.send.mockRejectedValue(failureOf('server', { status: 500 }));
    const { result } = await renderHook(() => useSyncStatus().status, { wrapper });

    await act(async () => {
      await test.session.enqueue(test.input('a'));
    });
    await waitFor(() => {
      expect(result.current).toEqual({ kind: 'pending', unsent: 1, failed: 0 });
    });
  });

  it('mientras se envía, «sincronizando»', async () => {
    const test = await newSession();
    setActiveSyncSession(test.session);
    test.send.mockImplementation(() => new Promise(() => undefined));
    const { result } = await renderHook(() => useSyncStatus().status, { wrapper });

    await act(async () => {
      await test.session.enqueue(test.input('a'));
    });
    await waitFor(() => {
      expect(result.current).toEqual({ kind: 'syncing', unsent: 1, failed: 0 });
    });
  });

  it('una escritura que el servidor rechaza para siempre queda «con error»', async () => {
    const test = await newSession();
    setActiveSyncSession(test.session);
    test.send.mockRejectedValue(forbidden);
    const { result } = await renderHook(() => useSyncStatus().status, { wrapper });

    await act(async () => {
      await test.session.enqueue(test.input('a'));
    });
    await waitFor(() => {
      expect(result.current).toEqual({ kind: 'failed', unsent: 0, failed: 1 });
    });
  });

  it('con la sesión caducada y algo guardado, «pausada»', async () => {
    const test = await newSession('cli-1', () => Promise.resolve('expired'));
    setActiveSyncSession(test.session);
    test.send.mockRejectedValue(failureOf('auth', { status: 401 }));
    const { result } = await renderHook(() => useSyncStatus().status, { wrapper });

    await act(async () => {
      await test.session.enqueue(test.input('a'));
    });
    await waitFor(() => {
      expect(result.current).toEqual({ kind: 'paused', unsent: 1, failed: 0 });
    });
  });

  it('al cerrarse la sesión de sincronización deja de enseñar nada', async () => {
    const test = await newSession();
    setActiveSyncSession(test.session);
    const { result } = await renderHook(() => useSyncStatus().status, { wrapper });
    await waitFor(() => {
      expect(result.current).not.toBeNull();
    });

    await act(async () => {
      setActiveSyncSession(null);
    });
    expect(result.current).toBeNull();
  });

  it('no enseña la cola de otra cuenta', async () => {
    const other = await newSession('cli-2');
    setActiveSyncSession(other.session);
    const { result } = await renderHook(() => useSyncStatus().status, { wrapper });
    await act(async () => {
      await other.session.enqueue(other.input('x'));
    });
    expect(result.current).toBeNull();
  });

  it('al cambiar de cuenta no se queda con lo de la anterior', async () => {
    const first = await newSession('cli-1');
    setActiveSyncSession(first.session);
    const { result } = await renderHook(() => useSyncStatus().status, { wrapper });
    await waitFor(() => {
      expect(result.current?.kind).toBe('synced');
    });

    await act(async () => {
      useSessionStore.getState().applySession(fakeAuthSession('cli-2'));
    });
    expect(result.current).toBeNull();

    const second = await newSession('cli-2');
    second.send.mockRejectedValue(failureOf('network'));
    await act(async () => {
      setActiveSyncSession(second.session);
      await second.session.enqueue(second.input('b'));
    });
    await waitFor(() => {
      expect(result.current).toEqual({ kind: 'waiting', unsent: 1, failed: 0 });
    });
  });

  it('si otra sesión sustituye a la activa, sigue a la nueva y deja de mirar a la vieja', async () => {
    const old = await newSession();
    old.send.mockRejectedValue(failureOf('network'));
    setActiveSyncSession(old.session);
    const { result } = await renderHook(() => useSyncStatus().status, { wrapper });
    await act(async () => {
      await old.session.enqueue(old.input('a'));
    });
    await waitFor(() => {
      expect(result.current?.kind).toBe('waiting');
    });

    // Hay UNA sesión por cuenta: la nueva sale de parar la vieja (como al cerrar sesión y volver a entrar).
    await act(async () => {
      await old.session.stop();
    });
    const fresh = await newSession();
    await act(async () => {
      setActiveSyncSession(fresh.session);
    });
    await waitFor(() => {
      expect(result.current).toEqual({ kind: 'synced', unsent: 0, failed: 0 });
    });

    await act(async () => {
      await fresh.session.enqueue(fresh.input('b'));
    });
    await waitFor(() => {
      expect(result.current?.unsent).toBe(0);
    });
  });

  it('si una lectura falla, lo registra y deja lo último que enseñó', async () => {
    const test = await newSession();
    setActiveSyncSession(test.session);
    test.send.mockRejectedValue(failureOf('network'));
    const { result } = await renderHook(() => useSyncStatus().status, { wrapper });
    await waitFor(() => {
      expect(result.current?.kind).toBe('synced');
    });

    jest.spyOn(test.session.repository, 'counts').mockRejectedValueOnce(new Error('disco lleno'));
    await act(async () => {
      await test.session.repository.clear();
    });
    await waitFor(() => {
      expect(records.some((record) => record.event === 'sync.queue_read_failed')).toBe(true);
    });
    expect(result.current?.kind).toBe('synced');
  });

  it('si una lectura vieja llega después de otra más reciente, la descarta', async () => {
    const test = await newSession();
    setActiveSyncSession(test.session);
    let finishStale: (counts: { pending: number; sending: number; failed: number }) => void = () =>
      undefined;
    const realCounts = test.session.repository.counts.bind(test.session.repository);
    jest.spyOn(test.session.repository, 'counts').mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishStale = resolve;
        }),
    );
    const { result } = await renderHook(() => useSyncStatus().status, { wrapper });

    // La primera lectura sigue en vuelo; llega otro aviso y su lectura (más reciente) acaba antes.
    await act(async () => {
      await test.session.repository.clear();
    });
    await waitFor(() => {
      expect(result.current?.kind).toBe('synced');
    });
    expect(await realCounts()).toEqual({ pending: 0, sending: 0, failed: 0 });

    await act(async () => {
      finishStale({ pending: 9, sending: 0, failed: 0 });
    });
    expect(result.current).toEqual({ kind: 'synced', unsent: 0, failed: 0 });
  });

  it('si la cola cambia pero lo leído es lo mismo, da el mismo valor (nadie se entera)', async () => {
    const test = await newSession();
    setActiveSyncSession(test.session);
    const { result } = await renderHook(() => useSyncStatus().status, { wrapper });
    await waitFor(() => {
      expect(result.current?.kind).toBe('synced');
    });
    const before = result.current;

    await act(async () => {
      await test.session.repository.clear();
      await test.session.repository.clear();
    });
    expect(result.current).toBe(before);
  });

  it('al desmontarse deja de escuchar a la cola y al motor', async () => {
    const test = await newSession();
    setActiveSyncSession(test.session);
    const stopQueue = jest.fn();
    const stopEngine = jest.fn();
    jest.spyOn(test.session.repository, 'subscribe').mockReturnValue(stopQueue);
    jest.spyOn(test.session.engine, 'subscribe').mockReturnValue(stopEngine);
    const { unmount } = await renderHook(() => useSyncStatus().status, { wrapper });
    await waitFor(() => {
      expect(test.session.repository.subscribe).toHaveBeenCalledTimes(1);
    });
    expect(stopQueue).not.toHaveBeenCalled();

    await unmount();

    expect(stopQueue).toHaveBeenCalledTimes(1);
    expect(stopEngine).toHaveBeenCalledTimes(1);
  });
});

describe('useCheckinWaiting', () => {
  const checkin = { entity: 'checkin', op: 'submit', payload: '{}' } as const;

  it('sí mientras un check-in espera; deja de estarlo cuando llega al servidor', async () => {
    const test = await newSession();
    test.send.mockRejectedValue(failureOf('network'));
    setActiveSyncSession(test.session);
    const { result } = await renderHook(() => useCheckinWaiting(), { wrapper });
    await act(async () => {
      await test.session.enqueue(test.input('w'));
    });
    expect(result.current).toBe(false);

    await act(async () => {
      await test.session.enqueue(test.input('c', checkin));
    });
    await waitFor(() => {
      expect(result.current).toBe(true);
    });

    test.send.mockResolvedValue(undefined);
    await act(async () => {
      test.sources.online(true);
    });
    await waitFor(() => {
      expect(result.current).toBe(false);
    });
  });

  it('uno que el servidor rechazó no espera: no va a salir solo', async () => {
    const test = await newSession();
    test.send.mockRejectedValue(forbidden);
    setActiveSyncSession(test.session);
    const { result } = await renderHook(
      () => ({ waiting: useCheckinWaiting(), queue: useQueueEntries().value }),
      { wrapper },
    );
    await act(async () => {
      await test.session.enqueue(test.input('c', checkin));
    });
    await waitFor(() => {
      expect(result.current.queue?.status.failed).toBe(1);
    });
    expect(result.current.waiting).toBe(false);
  });
});

describe('useQueueEntries', () => {
  it('sin sesión de sincronización, null', async () => {
    const { result } = await renderHook(() => useQueueEntries().value, { wrapper });
    expect(result.current).toBeNull();
  });

  it('con la cola vacía, sin filas y al día', async () => {
    const test = await newSession();
    setActiveSyncSession(test.session);
    const { result } = await renderHook(() => useQueueEntries().value, { wrapper });
    await waitFor(() => {
      expect(result.current).not.toBeNull();
    });
    expect(result.current?.entries).toEqual([]);
    expect(result.current?.status).toEqual({ kind: 'synced', unsent: 0, failed: 0 });
  });

  it('da las filas con las rechazadas primero, y el estado que resulta de contarlas', async () => {
    const test = await newSession();
    setActiveSyncSession(test.session);
    test.send.mockImplementation((entry) =>
      entry.id === 'bad'
        ? Promise.reject(forbidden)
        : Promise.reject(failureOf('server', { status: 500 })),
    );
    const { result } = await renderHook(() => useQueueEntries().value, { wrapper });

    await act(async () => {
      await test.session.enqueue(test.input('first'));
      await nextMillisecond();
      await test.session.enqueue(test.input('bad'));
    });
    await waitFor(() => {
      expect(result.current?.status.failed).toBe(1);
    });

    expect(result.current?.entries.map((entry) => [entry.id, entry.status])).toEqual([
      ['bad', 'failed'],
      ['first', 'pending'],
    ]);
    expect(result.current?.status).toEqual({ kind: 'failed', unsent: 1, failed: 1 });
  });

  it('se actualiza al reintentar y al descartar', async () => {
    const test = await newSession();
    setActiveSyncSession(test.session);
    test.send.mockRejectedValue(forbidden);
    const { result } = await renderHook(() => useQueueEntries().value, { wrapper });
    await act(async () => {
      await test.session.enqueue(test.input('a'));
    });
    await waitFor(() => {
      expect(result.current?.entries[0]?.status).toBe('failed');
    });

    await act(async () => {
      await test.session.discard('a');
    });
    await waitFor(() => {
      expect(result.current?.entries).toEqual([]);
    });
    expect(result.current?.status.kind).toBe('synced');
  });

  it('cuenta cada estado: en cola, enviándose y rechazadas', async () => {
    const test = await newSession();
    setActiveSyncSession(test.session);
    test.send.mockImplementation((entry) =>
      entry.id === 'bad' ? Promise.reject(forbidden) : new Promise(() => undefined),
    );
    const { result } = await renderHook(() => useQueueEntries().value, { wrapper });

    await act(async () => {
      await test.session.enqueue(test.input('bad'));
    });
    await waitFor(() => {
      expect(result.current?.status.failed).toBe(1);
    });
    await act(async () => {
      await test.session.enqueue(test.input('sent'));
      await nextMillisecond();
      await test.session.enqueue(test.input('queued', { entityKey: 'key-sent' }));
    });
    await waitFor(() => {
      expect(result.current?.entries.map((entry) => entry.status)).toEqual([
        'failed',
        'sending',
        'pending',
      ]);
    });
    expect(result.current?.status).toEqual({ kind: 'failed', unsent: 2, failed: 1 });
  });
});

type Counts = { pending: number; sending: number; failed: number };

/** Una sesión de mentira con la cola y la fase que se le den: deja cambiar las cuentas y avisar a quien escucha. */
function fakeQueueSession(userId: string, phase: SyncPhase, initial: Counts) {
  let counts = initial;
  const listeners = new Set<() => void>();
  const session = {
    userId,
    repository: {
      counts: () => Promise.resolve(counts),
      list: () => Promise.resolve([]),
      subscribe: (listener: () => void) => {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
    },
    engine: { getState: () => ({ phase }), subscribe: () => () => undefined },
  } as unknown as SyncSession;
  return {
    session,
    change(next: Counts) {
      counts = next;
      for (const listener of listeners) {
        listener();
      }
    },
  };
}

describe('useSyncStatus: cada cuenta de la cola cuenta por sí sola', () => {
  const cases: [string, SyncPhase, Counts, Counts, string][] = [
    [
      'esperando turno',
      'idle',
      { pending: 1, sending: 0, failed: 0 },
      { pending: 2, sending: 0, failed: 0 },
      'pending',
    ],
    [
      'enviándose',
      'syncing',
      { pending: 0, sending: 1, failed: 0 },
      { pending: 0, sending: 2, failed: 0 },
      'syncing',
    ],
    [
      'rechazadas',
      'idle',
      { pending: 0, sending: 0, failed: 1 },
      { pending: 0, sending: 0, failed: 2 },
      'failed',
    ],
  ];

  it.each(cases)('si solo cambian las %s, se entera', async (_name, phase, before, after, kind) => {
    const fake = fakeQueueSession('cli-1', phase, before);
    setActiveSyncSession(fake.session);
    const { result } = await renderHook(() => useSyncStatus().status, { wrapper });
    await waitFor(() => {
      expect(result.current).toEqual({
        kind,
        unsent: before.pending + before.sending,
        failed: before.failed,
      });
    });

    await act(async () => {
      fake.change(after);
    });

    await waitFor(() => {
      expect(result.current).toEqual({
        kind,
        unsent: after.pending + after.sending,
        failed: after.failed,
      });
    });
  });
});

describe('useQueueEntries: el estado cuenta con la fase del motor', () => {
  it('sin conexión, las filas guardadas están «en espera» (no «pendientes»)', async () => {
    const test = await newSession();
    setActiveSyncSession(test.session);
    test.send.mockRejectedValue(failureOf('network'));
    const { result } = await renderHook(() => useQueueEntries().value, { wrapper });

    await act(async () => {
      await test.session.enqueue(test.input('a'));
    });

    await waitFor(() => {
      expect(result.current?.status).toEqual({ kind: 'waiting', unsent: 1, failed: 0 });
    });
  });
});

describe('cuando otra sesión sustituye a la activa', () => {
  const synced = { kind: 'synced', unsent: 0, failed: 0 };

  it('si la nueva da lo mismo que la vieja, se enseña igualmente (y sigue a la nueva)', async () => {
    const old = await newSession();
    setActiveSyncSession(old.session);
    const { result } = await renderHook(() => useSyncStatus().status, { wrapper });
    await waitFor(() => {
      expect(result.current).toEqual(synced);
    });

    await act(async () => {
      await old.session.stop();
    });
    const fresh = await newSession();
    await act(async () => {
      setActiveSyncSession(fresh.session);
    });
    await waitFor(() => {
      expect(result.current).toEqual(synced);
    });

    fresh.send.mockRejectedValue(failureOf('network'));
    await act(async () => {
      await fresh.session.enqueue(fresh.input('b'));
    });
    await waitFor(() => {
      expect(result.current).toEqual({ kind: 'waiting', unsent: 1, failed: 0 });
    });
  });

  it('una lectura tardía de la vieja no pisa lo que ya se leyó de la nueva', async () => {
    const old = await newSession();
    let finishStale: (counts: Counts) => void = () => undefined;
    jest.spyOn(old.session.repository, 'counts').mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishStale = resolve;
        }),
    );
    setActiveSyncSession(old.session);
    const { result } = await renderHook(() => useSyncStatus().status, { wrapper });

    await act(async () => {
      await old.session.stop();
    });
    const fresh = await newSession();
    await act(async () => {
      setActiveSyncSession(fresh.session);
    });
    await waitFor(() => {
      expect(result.current).toEqual(synced);
    });

    await act(async () => {
      finishStale({ pending: 9, sending: 0, failed: 0 });
    });

    expect(result.current).toEqual(synced);
  });
});
