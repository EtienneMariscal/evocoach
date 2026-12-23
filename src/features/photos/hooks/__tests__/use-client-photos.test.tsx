import type { QueryClient } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { AppState, type AppStateStatus } from 'react-native';

import { createTestQueryClient, QueryTestProvider } from '@/core/query/test-utils';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';

import { photosRepository } from '../../data/photos-repository';
import type { ProgressPhoto } from '../../domain/photo-gallery';
import { clientPhotoListKey } from '../photos-keys';
import { CLIENT_PHOTOS_RECHECK_MS, useClientPhotos } from '../use-client-photos';

jest.mock('../../data/photos-repository', () => ({
  photosRepository: { list: jest.fn() },
}));

let mockFocused = true;
jest.mock('expo-router', () => ({ useIsFocused: () => mockFocused }));

const list = jest.mocked(photosRepository.list);

const PRO = 'pro-1';
const CLIENT_A = 'cli-a';
const CLIENT_B = 'cli-b';
const photoOf = (clientId: string): ProgressPhoto => ({
  id: `p-${clientId}`,
  localDate: '2026-12-01',
  pose: 'front',
  storagePath: `${clientId}/p-${clientId}.jpg`,
  width: 1200,
  height: 1600,
  sizeBytes: 400_000,
});

let client: QueryClient;
let appStateHandlers: ((state: AppStateStatus) => void)[] = [];

const appStateIs = (state: AppStateStatus) =>
  act(async () => {
    for (const handler of appStateHandlers) {
      handler(state);
    }
    await Promise.resolve();
  });

function wrapper({ children }: { children: ReactNode }) {
  return <QueryTestProvider client={client}>{children}</QueryTestProvider>;
}

beforeEach(() => {
  mockFocused = true;
  appStateHandlers = [];
  jest.spyOn(AppState, 'addEventListener').mockImplementation(((
    _event: string,
    handler: (state: AppStateStatus) => void,
  ) => {
    appStateHandlers.push(handler);
    return {
      remove: () => {
        appStateHandlers = appStateHandlers.filter((other) => other !== handler);
      },
    };
  }) as unknown as typeof AppState.addEventListener);
  client = createTestQueryClient();
  list.mockReset().mockImplementation((clientId) => Promise.resolve([photoOf(clientId)]));
  useSessionStore.setState(LOADING_SESSION);
  useSessionStore.getState().applySession(fakeAuthSession(PRO));
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
  client.clear();
  useSessionStore.setState(LOADING_SESSION);
});

describe('useClientPhotos', () => {
  it('lee las fotos DEL CLIENTE (no las del profesional) y las deja en `[photos, cuenta, client-list, cliente]`', async () => {
    const { result } = await renderHook(() => useClientPhotos(CLIENT_A), { wrapper });

    await waitFor(() => {
      expect(result.current.data).toEqual([photoOf(CLIENT_A)]);
    });
    expect(list).toHaveBeenCalledTimes(1);
    expect(list).toHaveBeenCalledWith(CLIENT_A);
    expect(client.getQueryData(['photos', PRO, 'client-list', CLIENT_A])).toEqual([
      photoOf(CLIENT_A),
    ]);
  });

  it('cada cliente tiene su propia lista: no se mezclan', async () => {
    const first = await renderHook(() => useClientPhotos(CLIENT_A), { wrapper });
    const second = await renderHook(() => useClientPhotos(CLIENT_B), { wrapper });

    await waitFor(() => {
      expect(first.result.current.data).toEqual([photoOf(CLIENT_A)]);
      expect(second.result.current.data).toEqual([photoOf(CLIENT_B)]);
    });
    expect(list).toHaveBeenCalledTimes(2);
  });

  it('solo vive en memoria: son datos de salud de un tercero en el móvil del profesional', async () => {
    const { result } = await renderHook(() => useClientPhotos(CLIENT_A), { wrapper });
    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });

    const query = client
      .getQueryCache()
      .find({ queryKey: clientPhotoListKey(PRO, CLIENT_A), exact: true });
    expect(query?.meta).toEqual({ persist: false });
  });

  it('sin sesión no lee nada', async () => {
    useSessionStore.getState().applySession(null);

    const { result } = await renderHook(() => useClientPhotos(CLIENT_A), { wrapper });

    expect(result.current.data).toBeUndefined();
    expect(result.current.fetchStatus).toBe('idle');
    expect(list).not.toHaveBeenCalled();
  });

  describe('si el permiso se retira con la pantalla abierta (T9.3)', () => {
    const later = (ms: number) => act(() => jest.advanceTimersByTimeAsync(ms));
    /** El hook con la lista ya leída, en una pantalla que está delante o no. */
    async function watching(clientId = CLIENT_A) {
      jest.useFakeTimers();
      const view = await renderHook(() => useClientPhotos(clientId), { wrapper });
      await later(0);
      expect(view.result.current.data).toEqual([photoOf(clientId)]);
      expect(list).toHaveBeenCalledTimes(1);
      return view;
    }

    it('vuelve a leer la lista sola cada pocos segundos y se queda sin fotos', async () => {
      expect(CLIENT_PHOTOS_RECHECK_MS).toBe(10_000);
      const { result } = await watching();
      list.mockResolvedValue([]);

      await later(9_000);
      expect(result.current.data).toHaveLength(1);
      await later(1_500);
      expect(result.current.data).toEqual([]);

      await later(10_000);
      expect(list).toHaveBeenCalledTimes(3);
    });

    it('una pantalla que no está delante no pregunta, ni al volver la app', async () => {
      mockFocused = false;
      await watching();

      await later(60_000);
      await appStateIs('active');
      await later(0);

      expect(list).toHaveBeenCalledTimes(1);
    });

    it('al volver la app a primer plano no espera al siguiente turno', async () => {
      const { result } = await watching();
      list.mockResolvedValue([]);

      await appStateIs('background');
      await later(0);
      expect(list).toHaveBeenCalledTimes(1);
      await appStateIs('active');
      await later(0);

      expect(list).toHaveBeenCalledTimes(2);
      expect(result.current.data).toEqual([]);
    });

    it('y solo vuelve a leer las de ese cliente', async () => {
      client.setQueryData(clientPhotoListKey(PRO, CLIENT_B), [photoOf(CLIENT_B)]);
      await watching(CLIENT_A);

      await appStateIs('active');
      await later(0);

      expect(client.getQueryState(clientPhotoListKey(PRO, CLIENT_B))?.isInvalidated).toBe(false);
    });

    it('al salir deja de preguntar y de escuchar', async () => {
      const { unmount } = await watching();
      expect(appStateHandlers).toHaveLength(1);

      await unmount();
      await later(60_000);

      expect(appStateHandlers).toHaveLength(0);
      expect(list).toHaveBeenCalledTimes(1);
    });
  });
});
