import type { QueryClient } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { createTestQueryClient, QueryTestProvider } from '@/core/query/test-utils';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';

import { photosRepository } from '../../data/photos-repository';
import type { ProgressPhoto } from '../../domain/photo-gallery';
import { photoListKey } from '../photos-keys';
import { usePhotos } from '../use-photos';

jest.mock('../../data/photos-repository', () => ({
  photosRepository: { list: jest.fn() },
}));

const list = jest.mocked(photosRepository.list);

const USER = 'u-1';
const PHOTO: ProgressPhoto = {
  id: 'p-1',
  localDate: '2026-12-01',
  pose: 'front',
  storagePath: `${USER}/p-1.jpg`,
  width: 1200,
  height: 1600,
  sizeBytes: 400_000,
};

let client: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return <QueryTestProvider client={client}>{children}</QueryTestProvider>;
}

beforeEach(() => {
  client = createTestQueryClient();
  list.mockReset().mockResolvedValue([PHOTO]);
  useSessionStore.setState(LOADING_SESSION);
  useSessionStore.getState().applySession(fakeAuthSession(USER));
});

afterEach(() => {
  client.clear();
  useSessionStore.setState(LOADING_SESSION);
});

describe('usePhotos', () => {
  it('lee las fotos de la cuenta con la sesión y las deja en `[photos, cuenta, list]`', async () => {
    const { result } = await renderHook(() => usePhotos(), { wrapper });

    await waitFor(() => {
      expect(result.current.data).toEqual([PHOTO]);
    });
    expect(list).toHaveBeenCalledTimes(1);
    expect(list).toHaveBeenCalledWith(USER);
    expect(client.getQueryData(['photos', USER, 'list'])).toEqual([PHOTO]);
  });

  it('solo vive en memoria: la marca de no persistir va en la consulta', async () => {
    const { result } = await renderHook(() => usePhotos(), { wrapper });
    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });

    const query = client.getQueryCache().find({ queryKey: photoListKey(USER), exact: true });
    expect(query?.meta).toEqual({ persist: false });
  });

  it('sin sesión no lee nada', async () => {
    useSessionStore.getState().applySession(null);

    const { result } = await renderHook(() => usePhotos(), { wrapper });

    expect(result.current.data).toBeUndefined();
    expect(result.current.fetchStatus).toBe('idle');
    expect(list).not.toHaveBeenCalled();
  });
});
