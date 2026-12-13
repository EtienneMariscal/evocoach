import type { QueryClient } from '@tanstack/react-query';
import { act, render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';

import { readAppVersion } from '@/core/config';
import type { QueryCacheStoreHandle } from '@/core/offline';
import {
  deleteQueryCacheStore,
  openQueryCacheStore,
  sweepOrphanedLocalData,
} from '@/core/offline/runtime';
import { queryCacheBuster, serializeQueryCache } from '@/core/query';
import { createTestQueryClient, QueryTestProvider } from '@/core/query/test-utils';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';

import { QUERY_CACHE_RESTORE_TIMEOUT_MS } from '../../hooks/use-persisted-query-cache';
import { PersistedQueryCache as PersistedQueryCacheFromIndex } from '../../index';
import { PersistedQueryCache } from '../PersistedQueryCache';

const open = jest.mocked(openQueryCacheStore);
const remove = jest.mocked(deleteQueryCacheStore);
const sweep = jest.mocked(sweepOrphanedLocalData);

let client: QueryClient;

function fakeStore(payload: string | null = null) {
  return {
    load: jest.fn(() => Promise.resolve(payload)),
    save: jest.fn((_payload: string) => Promise.resolve()),
    clear: jest.fn(() => Promise.resolve()),
    close: jest.fn(() => Promise.resolve()),
  } satisfies QueryCacheStoreHandle;
}

function dumpFor(userId: string): string {
  const source = createTestQueryClient();
  source.setQueryData(['today', userId, 'plan'], 'del disco', { updatedAt: Date.now() - 1000 });
  const { payload } = serializeQueryCache(
    source,
    { userId, buster: queryCacheBuster(readAppVersion()) },
    Date.now(),
  );
  source.clear();
  return payload;
}

const app = () => (
  <QueryTestProvider client={client}>
    <PersistedQueryCache>
      <Text>la app</Text>
    </PersistedQueryCache>
  </QueryTestProvider>
);

const advance = (ms: number) =>
  act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });

beforeEach(() => {
  jest.useFakeTimers();
  client = createTestQueryClient();
  open.mockReset().mockImplementation(() => Promise.resolve(fakeStore()));
  remove.mockReset().mockResolvedValue(undefined);
  sweep.mockClear();
  useSessionStore.setState(LOADING_SESSION);
});

afterEach(() => {
  jest.useRealTimers();
  client.clear();
});

describe('PersistedQueryCache', () => {
  it('el índice de la feature lo exporta', () => {
    expect(PersistedQueryCacheFromIndex).toBe(PersistedQueryCache);
  });

  it('sin sesión pinta la app enseguida y no abre nada', async () => {
    useSessionStore.getState().applySession(null);
    await render(app());

    expect(screen.getByText('la app')).toBeOnTheScreen();
    expect(open).not.toHaveBeenCalled();
  });

  it('arrancando con una cuenta no pinta la app hasta tener restaurada su caché', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    let finishLoad: (payload: string | null) => void = () => undefined;
    const store = fakeStore();
    store.load.mockImplementation(
      () =>
        new Promise<string | null>((resolve) => {
          finishLoad = resolve;
        }),
    );
    open.mockResolvedValue(store);

    await render(app());
    await advance(0);
    expect(screen.queryByText('la app')).toBeNull();
    expect(client.getQueryData(['today', 'cli-1', 'plan'])).toBeUndefined();

    await act(async () => {
      finishLoad(dumpFor('cli-1'));
      await jest.advanceTimersByTimeAsync(0);
    });

    // Cuando la app se pinta, lo guardado ya está en la caché: sus pantallas lo leen en el primer fotograma.
    expect(screen.getByText('la app')).toBeOnTheScreen();
    expect(client.getQueryData(['today', 'cli-1', 'plan'])).toBe('del disco');
  });

  it('si el disco falla, pinta la app igualmente (sin caché en disco)', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    open.mockRejectedValue(new Error('SQLCipher is not available'));

    await render(app());
    await advance(0);

    expect(screen.getByText('la app')).toBeOnTheScreen();
  });

  it('si el disco tarda más de 3 s, pinta la app sin esperar más', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    open.mockImplementation(() => new Promise<QueryCacheStoreHandle>(() => undefined));

    await render(app());
    await advance(QUERY_CACHE_RESTORE_TIMEOUT_MS - 1);
    expect(screen.queryByText('la app')).toBeNull();
    await advance(1);
    expect(screen.getByText('la app')).toBeOnTheScreen();
  });

  it('solo espera en el arranque: iniciar sesión después no oculta la app', async () => {
    useSessionStore.getState().applySession(null);
    await render(app());
    open.mockImplementation(() => new Promise<QueryCacheStoreHandle>(() => undefined));

    await act(async () => {
      useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
      await jest.advanceTimersByTimeAsync(0);
    });

    expect(screen.getByText('la app')).toBeOnTheScreen();
  });

  it('una vez pintada, cambiar de cuenta o cerrar sesión no la oculta de nuevo', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    await render(app());
    await advance(0);
    expect(screen.getByText('la app')).toBeOnTheScreen();

    open.mockImplementation(() => new Promise<QueryCacheStoreHandle>(() => undefined));
    await act(async () => {
      useSessionStore.getState().applySession(fakeAuthSession('cli-2'));
      await jest.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByText('la app')).toBeOnTheScreen();

    await act(async () => {
      useSessionStore.getState().applySession(null);
      await jest.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByText('la app')).toBeOnTheScreen();
    expect(remove).toHaveBeenCalledWith('cli-1');
    expect(remove).toHaveBeenCalledWith('cli-2');
  });
  it('al arrancar barre los ficheros de cuentas que ya no tienen sesión, sin hacer esperar a la app (T6.10)', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    sweep.mockReturnValue(new Promise(() => undefined));

    await render(app());
    await advance(0);

    expect(sweep).toHaveBeenCalledTimes(1);
    expect(sweep.mock.calls[0]?.[0]()).toBe('cli-1');
    expect(screen.getByText('la app')).toBeOnTheScreen();
  });
});
