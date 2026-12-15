import type { QueryClient } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { AppError } from '@/core/errors';
import { createTestQueryClient, QueryTestProvider } from '@/core/query/test-utils';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';

import { photosRepository } from '../../data/photos-repository';
import type { ProgressPhoto } from '../../domain/photo-gallery';
import { photoListKey, photoUrlKey } from '../photos-keys';
import { useDeletePhoto } from '../use-delete-photo';

jest.mock('../../data/photos-repository', () => ({
  photosRepository: { remove: jest.fn() },
}));
// El aviso y la confirmación son del flujo; aquí se prueba la mutación.
jest.mock('@/features/feedback', () => ({ useToast: () => ({ showError: jest.fn() }) }));

const remove = jest.mocked(photosRepository.remove);

const USER = 'u-1';
const photo = (id: string): ProgressPhoto => ({
  id,
  localDate: '2026-12-01',
  pose: 'front',
  storagePath: `${USER}/${id}.jpg`,
  width: 1200,
  height: 1600,
  sizeBytes: 400_000,
});
const A = photo('a');
const B = photo('b');

let client: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return <QueryTestProvider client={client}>{children}</QueryTestProvider>;
}

/** La lista y las URLs de las dos fotos ya leídas, como las deja la galería abierta. */
function seedCache() {
  client.setQueryData(photoListKey(USER), [A, B]);
  client.setQueryData(photoUrlKey(USER, 'a'), 'https://storage.test/a');
  client.setQueryData(photoUrlKey(USER, 'b'), 'https://storage.test/b');
}

beforeEach(() => {
  client = createTestQueryClient();
  remove.mockReset().mockResolvedValue(undefined);
  useSessionStore.setState(LOADING_SESSION);
  useSessionStore.getState().applySession(fakeAuthSession(USER));
});

afterEach(() => {
  client.clear();
  useSessionStore.setState(LOADING_SESSION);
});

describe('useDeletePhoto', () => {
  it('borra la foto de la cuenta con su cliente y su id', async () => {
    const { result } = await renderHook(() => useDeletePhoto(), { wrapper });

    await act(async () => {
      await result.current.mutateAsync('a');
    });

    expect(remove).toHaveBeenCalledTimes(1);
    expect(remove).toHaveBeenCalledWith({ clientId: USER, photoId: 'a' });
  });

  it('al confirmar el servidor, la foto sale de la lista y se olvida su URL; las demás no se tocan', async () => {
    seedCache();
    const { result } = await renderHook(() => useDeletePhoto(), { wrapper });
    // La relectura no se resuelve: lo que se ve es lo que se hizo SIN esperarla.
    const invalidate = jest.spyOn(client, 'invalidateQueries').mockResolvedValue(undefined);

    await act(async () => {
      await result.current.mutateAsync('a');
    });

    expect(client.getQueryData(photoListKey(USER))).toEqual([B]);
    expect(client.getQueryData(photoUrlKey(USER, 'a'))).toBeUndefined();
    expect(client.getQueryData(photoUrlKey(USER, 'b'))).toBe('https://storage.test/b');
    expect(invalidate).toHaveBeenCalledWith({ queryKey: photoListKey(USER) });
  });

  it('si no se pudo borrar, la lista y las URLs siguen como estaban, pero se vuelve a leer la lista', async () => {
    seedCache();
    remove.mockRejectedValue(new AppError('network'));
    const { result } = await renderHook(() => useDeletePhoto(), { wrapper });
    const invalidate = jest.spyOn(client, 'invalidateQueries').mockResolvedValue(undefined);

    await act(async () => {
      await result.current.mutateAsync('a').catch(() => undefined);
    });

    expect(client.getQueryData(photoListKey(USER))).toEqual([A, B]);
    expect(client.getQueryData(photoUrlKey(USER, 'a'))).toBe('https://storage.test/a');
    // Puede haberse borrado el archivo y no la fila: lo que se ve tiene que ser lo que hay.
    expect(invalidate).toHaveBeenCalledWith({ queryKey: photoListKey(USER) });
  });

  it('el fallo llega a quien llama tal cual, para avisar con el texto de su código', async () => {
    remove.mockRejectedValue(new AppError('server'));
    const { result } = await renderHook(() => useDeletePhoto(), { wrapper });

    let failure: unknown;
    await act(async () => {
      failure = await result.current.mutateAsync('a').catch((error: unknown) => error);
    });

    expect(failure).toBeInstanceOf(AppError);
    expect(failure).toMatchObject({ code: 'server' });
  });

  it('sin la lista leída no inventa una al borrar', async () => {
    const { result } = await renderHook(() => useDeletePhoto(), { wrapper });

    await act(async () => {
      await result.current.mutateAsync('a');
    });

    expect(client.getQueryData(photoListKey(USER))).toBeUndefined();
  });

  it('sin sesión no borra nada y falla como «sesión»', async () => {
    useSessionStore.getState().applySession(null);
    const { result } = await renderHook(() => useDeletePhoto(), { wrapper });

    let failure: unknown;
    await act(async () => {
      failure = await result.current.mutateAsync('a').catch((error: unknown) => error);
    });

    expect(failure).toMatchObject({ code: 'auth' });
    expect(remove).not.toHaveBeenCalled();
  });
});
