import type { QueryClient } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { AppState, type AppStateStatus } from 'react-native';

import { readAppVersion } from '@/core/config';
import { addLogSink, resetLogSinks, type LogRecord } from '@/core/logging';
import type { QueryCacheStoreHandle } from '@/core/offline';
import { deleteQueryCacheStore, openQueryCacheStore } from '@/core/offline/runtime';
import { QUERY_CACHE_SAVE_INTERVAL_MS, queryCacheBuster, serializeQueryCache } from '@/core/query';
import { createTestQueryClient, QueryTestProvider } from '@/core/query/test-utils';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';

import {
  QUERY_CACHE_RESTORE_TIMEOUT_MS,
  usePersistedQueryCache,
} from '../use-persisted-query-cache';

const open = jest.mocked(openQueryCacheStore);
const remove = jest.mocked(deleteQueryCacheStore);

const A = 'cli-a';
const B = 'cli-b';
const keyOf = (userId: string, ...rest: string[]) => ['today', userId, ...rest] as const;
const records: LogRecord[] = [];

let client: QueryClient;

function fakeStore(payload: string | null = null) {
  return {
    load: jest.fn(() => Promise.resolve(payload)),
    save: jest.fn((_payload: string) => Promise.resolve()),
    clear: jest.fn(() => Promise.resolve()),
    close: jest.fn(() => Promise.resolve()),
  } satisfies QueryCacheStoreHandle;
}

/** Un volcado como el que dejaría la app con `userId` y esta misma versión. */
function dumpFor(userId: string, data: unknown, updatedAt = Date.now() - 60_000): string {
  const source = createTestQueryClient();
  source.setQueryData(keyOf(userId, 'plan'), data, { updatedAt });
  const { payload } = serializeQueryCache(
    source,
    { userId, buster: queryCacheBuster(readAppVersion()) },
    Date.now(),
  );
  source.clear();
  return payload;
}

/** Intercepta los avisos de cambio de estado de la app: `emit` los lanza y `removed` cuenta las bajas. */
function captureAppState() {
  const handlers: ((status: AppStateStatus) => void)[] = [];
  const removed = jest.fn();
  jest.spyOn(AppState, 'addEventListener').mockImplementation((type, handler) => {
    if (type === 'change') {
      handlers.push(handler);
    }
    return { remove: removed };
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

beforeEach(() => {
  jest.useFakeTimers();
  client = createTestQueryClient();
  records.length = 0;
  resetLogSinks();
  addLogSink((record) => records.push(record));
  open.mockReset().mockImplementation(() => Promise.resolve(fakeStore()));
  remove.mockReset().mockResolvedValue(undefined);
  useSessionStore.setState(LOADING_SESSION);
});

afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
  client.clear();
  resetLogSinks();
});

describe('usePersistedQueryCache', () => {
  describe('sin sesión', () => {
    it('no abre nada, no espera a nada y no borra nada', async () => {
      useSessionStore.getState().applySession(null);
      const { result } = await renderHook(() => usePersistedQueryCache(), { wrapper });
      await advance(QUERY_CACHE_RESTORE_TIMEOUT_MS * 2);

      expect(result.current).toBeNull();
      expect(open).not.toHaveBeenCalled();
      expect(remove).not.toHaveBeenCalled();
    });

    it('entrar con una cuenta tampoco borra nada: no había cuenta que se fuera', async () => {
      const { result } = await renderHook(() => usePersistedQueryCache(), { wrapper });
      await signIn(A);
      await advance(0);

      expect(remove).not.toHaveBeenCalled();
      expect(open).toHaveBeenCalledWith(A);
      expect(result.current).toBe(A);
    });
  });

  describe('con sesión', () => {
    beforeEach(async () => {
      await signIn(A);
    });

    it('abre la caché de la cuenta, restaura lo guardado y da el id de la cuenta cuando ha terminado', async () => {
      const store = fakeStore(dumpFor(A, { name: 'Dieta' }));
      open.mockResolvedValue(store);

      const { result } = await renderHook(() => usePersistedQueryCache(), { wrapper });
      await advance(0);

      expect(open).toHaveBeenCalledWith(A);
      expect(store.load).toHaveBeenCalledTimes(1);
      expect(client.getQueryData(keyOf(A, 'plan'))).toEqual({ name: 'Dieta' });
      expect(result.current).toBe(A);
    });

    it('lo restaurado queda para volver a pedirse', async () => {
      open.mockResolvedValue(fakeStore(dumpFor(A, 'del disco')));
      await renderHook(() => usePersistedQueryCache(), { wrapper });
      await advance(0);

      expect(client.getQueryState(keyOf(A, 'plan'))?.isInvalidated).toBe(true);
    });

    it('un volcado de otra cuenta no se restaura', async () => {
      open.mockResolvedValue(fakeStore(dumpFor(B, 'de B')));
      const { result } = await renderHook(() => usePersistedQueryCache(), { wrapper });
      await advance(0);

      expect(client.getQueryCache().getAll()).toHaveLength(0);
      expect(result.current).toBe(A);
    });

    it('guarda los cambios de las consultas de la cuenta, como mucho una vez por segundo', async () => {
      const store = fakeStore();
      open.mockResolvedValue(store);
      await renderHook(() => usePersistedQueryCache(), { wrapper });
      await advance(QUERY_CACHE_SAVE_INTERVAL_MS);
      store.save.mockClear();

      await act(() => {
        client.setQueryData(keyOf(A, 'plan'), { v: 1 });
        client.setQueryData(keyOf(A, 'plan'), { v: 2 });
      });
      await advance(QUERY_CACHE_SAVE_INTERVAL_MS - 1);
      expect(store.save).not.toHaveBeenCalled();
      await advance(1);

      expect(store.save).toHaveBeenCalledTimes(1);
      expect(store.save.mock.calls[0]?.[0]).toContain('"v":2');
    });

    it('no guarda nada antes de terminar de restaurar (una caché a medias pisaría el volcado sin leer)', async () => {
      let finishLoad: (payload: string | null) => void = () => undefined;
      const store = fakeStore();
      store.load.mockImplementation(
        () =>
          new Promise<string | null>((resolve) => {
            finishLoad = resolve;
          }),
      );
      open.mockResolvedValue(store);

      await renderHook(() => usePersistedQueryCache(), { wrapper });
      await act(() => {
        client.setQueryData(keyOf(A, 'nueva'), 'x');
      });
      await advance(QUERY_CACHE_SAVE_INTERVAL_MS * 3);
      expect(store.save).not.toHaveBeenCalled();

      finishLoad(null);
      await advance(QUERY_CACHE_SAVE_INTERVAL_MS);
      expect(store.save).toHaveBeenCalledTimes(1);
      expect(store.save.mock.calls[0]?.[0]).toContain('"nueva"');
    });

    it('si el almacén no se puede abrir lo registra, sigue sin caché en disco y da la cuenta por terminada', async () => {
      open.mockRejectedValue(new Error('SQLCipher is not available'));

      const { result } = await renderHook(() => usePersistedQueryCache(), { wrapper });
      await advance(0);

      expect(result.current).toBe(A);
      expect(records.map((record) => [record.level, record.event])).toEqual([
        ['warn', 'query_cache.start_failed'],
      ]);
      await act(() => {
        client.setQueryData(keyOf(A, 'plan'), 'x');
      });
      await advance(QUERY_CACHE_SAVE_INTERVAL_MS * 2);
      expect(jest.getTimerCount()).toBe(0);
    });

    it('si el disco tarda más de 3 s da la cuenta por terminada, y si la caché llega después se restaura igualmente', async () => {
      let openStore: (store: QueryCacheStoreHandle) => void = () => undefined;
      open.mockImplementation(
        () =>
          new Promise<QueryCacheStoreHandle>((resolve) => {
            openStore = resolve;
          }),
      );
      const { result } = await renderHook(() => usePersistedQueryCache(), { wrapper });

      await advance(QUERY_CACHE_RESTORE_TIMEOUT_MS - 1);
      expect(result.current).toBeNull();
      await advance(1);
      expect(result.current).toBe(A);

      openStore(fakeStore(dumpFor(A, 'tarde')));
      await advance(0);
      expect(client.getQueryData(keyOf(A, 'plan'))).toBe('tarde');
    });

    describe('al irse la app a segundo plano', () => {
      it('escribe ya lo pendiente, y volver a primer plano no escribe', async () => {
        const appState = captureAppState();
        const store = fakeStore();
        open.mockResolvedValue(store);
        await renderHook(() => usePersistedQueryCache(), { wrapper });
        await advance(QUERY_CACHE_SAVE_INTERVAL_MS);
        store.save.mockClear();

        await act(() => {
          client.setQueryData(keyOf(A, 'plan'), 'x');
        });
        appState.emit('active');
        await advance(0);
        expect(store.save).not.toHaveBeenCalled();

        appState.emit('background');
        await advance(0);
        expect(store.save).toHaveBeenCalledTimes(1);
      });

      it('también con «inactive» (iOS), y antes de que la persistencia haya empezado no hace nada', async () => {
        const appState = captureAppState();
        let finishOpen: (store: QueryCacheStoreHandle) => void = () => undefined;
        open.mockImplementation(
          () =>
            new Promise<QueryCacheStoreHandle>((resolve) => {
              finishOpen = resolve;
            }),
        );
        const store = fakeStore();
        await renderHook(() => usePersistedQueryCache(), { wrapper });

        expect(() => {
          appState.emit('background');
        }).not.toThrow();

        finishOpen(store);
        await advance(0);
        store.save.mockClear();
        await act(() => {
          client.setQueryData(keyOf(A, 'plan'), 'x');
        });
        appState.emit('inactive');
        await advance(0);
        expect(store.save).toHaveBeenCalledTimes(1);
      });

      it('deja de escuchar al desmontarse', async () => {
        const appState = captureAppState();
        const { unmount } = await renderHook(() => usePersistedQueryCache(), { wrapper });
        await advance(0);
        expect(appState.removed).not.toHaveBeenCalled();
        await unmount();
        expect(appState.removed).toHaveBeenCalledTimes(1);
      });
    });

    describe('al desmontarse', () => {
      it('deja de guardar y NO borra la caché: la cuenta sigue siendo la misma', async () => {
        const store = fakeStore();
        open.mockResolvedValue(store);
        const { unmount } = await renderHook(() => usePersistedQueryCache(), { wrapper });
        await advance(QUERY_CACHE_SAVE_INTERVAL_MS);
        store.save.mockClear();

        await unmount();
        await act(() => {
          client.setQueryData(keyOf(A, 'plan'), 'x');
        });
        await advance(QUERY_CACHE_SAVE_INTERVAL_MS * 3);

        expect(store.save).not.toHaveBeenCalled();
        expect(remove).not.toHaveBeenCalled();
      });

      it('si aún se estaba abriendo, no la lee ni empieza a guardar después', async () => {
        let finishOpen: (store: QueryCacheStoreHandle) => void = () => undefined;
        open.mockImplementation(
          () =>
            new Promise<QueryCacheStoreHandle>((resolve) => {
              finishOpen = resolve;
            }),
        );
        const store = fakeStore(dumpFor(A, 'x'));
        const { unmount, result } = await renderHook(() => usePersistedQueryCache(), { wrapper });
        await unmount();

        finishOpen(store);
        await advance(QUERY_CACHE_SAVE_INTERVAL_MS * 2);

        expect(store.load).not.toHaveBeenCalled();
        expect(store.save).not.toHaveBeenCalled();
        expect(client.getQueryCache().getAll()).toHaveLength(0);
        expect(result.current).toBeNull();
      });

      it('si se desmonta mientras lee, no empieza a guardar', async () => {
        let finishLoad: (payload: string | null) => void = () => undefined;
        const store = fakeStore();
        store.load.mockImplementation(
          () =>
            new Promise<string | null>((resolve) => {
              finishLoad = resolve;
            }),
        );
        open.mockResolvedValue(store);
        const { unmount } = await renderHook(() => usePersistedQueryCache(), { wrapper });
        await advance(0);
        await unmount();

        finishLoad(dumpFor(A, 'x'));
        await advance(QUERY_CACHE_SAVE_INTERVAL_MS * 2);
        expect(store.save).not.toHaveBeenCalled();
        expect(client.getQueryCache().getAll()).toHaveLength(0);
      });

      it('si la apertura falla después de desmontarse, no lo registra ni cambia nada', async () => {
        let failOpen: (error: Error) => void = () => undefined;
        open.mockImplementation(
          () =>
            new Promise<QueryCacheStoreHandle>((_, reject) => {
              failOpen = reject;
            }),
        );
        const { unmount } = await renderHook(() => usePersistedQueryCache(), { wrapper });
        await unmount();
        failOpen(new Error('x'));
        await advance(0);
        expect(records.map((record) => record.event)).toEqual(['query_cache.start_failed']);
      });
    });
  });

  describe('al irse la cuenta', () => {
    it('cerrar la sesión borra la caché de esa cuenta y no guarda el vaciado de la memoria', async () => {
      await signIn(A);
      const store = fakeStore();
      open.mockResolvedValue(store);
      await renderHook(() => usePersistedQueryCache(), { wrapper });
      await advance(QUERY_CACHE_SAVE_INTERVAL_MS);
      store.save.mockClear();

      await signOut();
      // Lo que hace `useClearQueriesOnAccountChange` al irse la cuenta.
      await act(() => {
        client.clear();
      });
      await advance(QUERY_CACHE_SAVE_INTERVAL_MS * 3);

      expect(remove).toHaveBeenCalledTimes(1);
      expect(remove).toHaveBeenCalledWith(A);
      expect(store.save).not.toHaveBeenCalled();
    });

    it('pasar de una cuenta a otra borra la de la primera y abre la de la segunda', async () => {
      await signIn(A);
      await renderHook(() => usePersistedQueryCache(), { wrapper });
      await advance(0);
      open.mockClear();

      await signIn(B);
      await advance(0);

      expect(remove).toHaveBeenCalledTimes(1);
      expect(remove).toHaveBeenCalledWith(A);
      expect(open).toHaveBeenCalledTimes(1);
      expect(open).toHaveBeenCalledWith(B);
    });

    it('un fallo al borrar se registra y no rompe nada', async () => {
      await signIn(A);
      remove.mockRejectedValue(new Error('Keystore no disponible'));
      await renderHook(() => usePersistedQueryCache(), { wrapper });
      await advance(0);

      await signOut();
      await advance(0);

      expect(records.map((record) => [record.level, record.event])).toEqual([
        ['warn', 'query_cache.delete_failed'],
      ]);
    });

    it('volver a entrar con la misma cuenta empieza con la caché vacía, no con la de antes', async () => {
      await signIn(A);
      await renderHook(() => usePersistedQueryCache(), { wrapper });
      await advance(0);

      await signOut();
      await advance(0);
      expect(remove).toHaveBeenCalledWith(A);

      open.mockClear();
      await signIn(A);
      await advance(0);
      expect(open).toHaveBeenCalledWith(A);
      // Primero se borra y después se abre: el orden lo garantiza `native.ts` (una cola por cuenta).
      expect(remove.mock.invocationCallOrder[0]).toBeLessThan(
        open.mock.invocationCallOrder[0] ?? 0,
      );
    });
  });
});
