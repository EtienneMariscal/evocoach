import type { QueryClient } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { createTestQueryClient, QueryTestProvider } from '@/core/query/test-utils';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';

import { photosRepository } from '../../data/photos-repository';
import type { ProgressPhoto } from '../../domain/photo-gallery';
import { clientPhotoListKey } from '../photos-keys';
import { useClientPhotos } from '../use-client-photos';

jest.mock('../../data/photos-repository', () => ({
  photosRepository: { list: jest.fn() },
}));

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

function wrapper({ children }: { children: ReactNode }) {
  return <QueryTestProvider client={client}>{children}</QueryTestProvider>;
}

beforeEach(() => {
  client = createTestQueryClient();
  list.mockReset().mockImplementation((clientId) => Promise.resolve([photoOf(clientId)]));
  useSessionStore.setState(LOADING_SESSION);
  useSessionStore.getState().applySession(fakeAuthSession(PRO));
});

afterEach(() => {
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
});
