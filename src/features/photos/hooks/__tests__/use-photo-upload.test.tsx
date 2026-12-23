import type { QueryClient } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { AppError } from '@/core/errors';
import { createTestQueryClient, QueryTestProvider } from '@/core/query/test-utils';
import { UploadCancelledError } from '@/core/supabase/upload-cancelled-error';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';

import { photosRepository } from '../../data/photos-repository';
import type { PreparedPhoto } from '../../domain/photo-rules';
import { photoConsentKey, photoListKey } from '../photos-keys';
import { usePhotoUpload } from '../use-photo-upload';

jest.mock('../../data/photos-repository', () => ({
  photosRepository: { save: jest.fn() },
}));

const save = jest.mocked(photosRepository.save);

const USER = 'u-1';
const PHOTO: PreparedPhoto = {
  uri: 'file:///cache/ready.jpg',
  width: 1200,
  height: 1600,
  bytes: 400_000,
};
const DETAILS = { pose: 'front', localDate: '2026-12-01' } as const;

let client: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return <QueryTestProvider client={client}>{children}</QueryTestProvider>;
}

beforeEach(() => {
  client = createTestQueryClient();
  save.mockReset().mockResolvedValue(undefined);
  useSessionStore.setState(LOADING_SESSION);
  useSessionStore.getState().applySession(fakeAuthSession(USER));
});

afterEach(() => {
  client.clear();
  useSessionStore.setState(LOADING_SESSION);
});

describe('usePhotoUpload · la galería al guardar (T7.4)', () => {
  it('al guardar una foto, la lista de fotos queda invalidada (la nueva tiene que salir en la galería)', async () => {
    client.setQueryData(photoListKey(USER), []);
    const { result } = await renderHook(() => usePhotoUpload(), { wrapper });

    await act(async () => {
      await result.current.save(PHOTO, DETAILS);
    });

    expect(client.getQueryState(photoListKey(USER))?.isInvalidated).toBe(true);
  });

  it('solo invalida la lista de ESA cuenta', async () => {
    client.setQueryData(photoListKey('otra'), []);
    const { result } = await renderHook(() => usePhotoUpload(), { wrapper });

    await act(async () => {
      await result.current.save(PHOTO, DETAILS);
    });

    expect(client.getQueryState(photoListKey('otra'))?.isInvalidated).toBe(false);
  });

  it('si guardar falla, la lista no se toca', async () => {
    client.setQueryData(photoListKey(USER), []);
    save.mockRejectedValue(new AppError('network'));
    const { result } = await renderHook(() => usePhotoUpload(), { wrapper });

    await act(async () => {
      await result.current.save(PHOTO, DETAILS).catch(() => undefined);
    });

    expect(client.getQueryState(photoListKey(USER))?.isInvalidated).toBe(false);
  });

  it('si se cancela la subida, la lista no se toca', async () => {
    client.setQueryData(photoListKey(USER), []);
    save.mockRejectedValue(new UploadCancelledError());
    const { result } = await renderHook(() => usePhotoUpload(), { wrapper });

    let saved: boolean | undefined;
    await act(async () => {
      saved = await result.current.save(PHOTO, DETAILS);
    });

    expect(saved).toBe(false);
    expect(client.getQueryState(photoListKey(USER))?.isInvalidated).toBe(false);
  });
});

describe('usePhotoUpload · el permiso retirado desde otro sitio (T9.3)', () => {
  const failing = async (code: 'consent_missing' | 'forbidden') => {
    client.setQueryData(photoConsentKey(USER), true);
    client.setQueryData(photoConsentKey('otra'), true);
    save.mockRejectedValue(new AppError(code));
    const { result } = await renderHook(() => usePhotoUpload(), { wrapper });
    await act(async () => {
      await expect(result.current.save(PHOTO, DETAILS)).rejects.toMatchObject({ code });
    });
    return [USER, 'otra'].map((id) => client.getQueryState(photoConsentKey(id))?.isInvalidated);
  };

  it('si la base dice que falta el permiso, el de esa cuenta se vuelve a leer', async () => {
    expect(await failing('consent_missing')).toEqual([true, false]);
  });

  it('con cualquier otro fallo no se toca', async () => {
    expect(await failing('forbidden')).toEqual([false, false]);
  });
});
