import { onlineManager, type QueryClient } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { AppError } from '@/core/errors';
import { createTestQueryClient, QueryTestProvider } from '@/core/query/test-utils';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';

import { photosRepository } from '../../data/photos-repository';
import {
  PHOTO_URL_STALE_MS,
  PHOTO_URL_TTL_SECONDS,
  type ProgressPhoto,
} from '../../domain/photo-gallery';
import { photoUrlKey } from '../photos-keys';
import { usePhotoUrl, type PhotoUrl } from '../use-photo-url';

jest.mock('../../data/photos-repository', () => ({
  photosRepository: { signedUrl: jest.fn() },
}));

const signedUrl = jest.mocked(photosRepository.signedUrl);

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
const FRESH_URL = 'https://storage.test/sign/fresca?token=1';
const OLD_URL = 'https://storage.test/sign/vieja?token=0';

let client: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return <QueryTestProvider client={client}>{children}</QueryTestProvider>;
}

/** Monta el hook y apunta el estado de CADA render: lo que se vio, no solo lo último. */
async function mount() {
  const seen: PhotoUrl['status'][] = [];
  const urls: (string | undefined)[] = [];
  const view = await renderHook(
    () => {
      const result = usePhotoUrl(PHOTO);
      seen.push(result.status);
      urls.push(result.status === 'ready' ? result.url : undefined);
      return result;
    },
    { wrapper },
  );
  return { ...view, seen, urls };
}

beforeEach(() => {
  client = createTestQueryClient();
  signedUrl.mockReset().mockResolvedValue(FRESH_URL);
  useSessionStore.setState(LOADING_SESSION);
  useSessionStore.getState().applySession(fakeAuthSession(USER));
});

afterEach(() => {
  client.clear();
  onlineManager.setOnline(true);
  useSessionStore.setState(LOADING_SESSION);
});

describe('usePhotoUrl · lo que pide y lo que guarda', () => {
  it('pide la URL de la ruta de la foto y pasa de «cargando» a «lista»', async () => {
    const { result, seen } = await mount();

    expect(result.current.status).toBe('loading');
    await waitFor(() => {
      expect(result.current).toEqual({ status: 'ready', url: FRESH_URL });
    });
    expect(signedUrl).toHaveBeenCalledTimes(1);
    expect(signedUrl).toHaveBeenCalledWith(`${USER}/p-1.jpg`);
    expect(seen[0]).toBe('loading');
  });

  it('la consulta no se persiste y dura lo que la URL: ni a disco ni en memoria más de lo debido', async () => {
    const { result } = await mount();
    await waitFor(() => {
      expect(result.current.status).toBe('ready');
    });

    const query = client.getQueryCache().find({ queryKey: photoUrlKey(USER, 'p-1'), exact: true });
    expect(query?.meta).toEqual({ persist: false });
    expect(query?.observers[0]?.options.staleTime).toBe(PHOTO_URL_STALE_MS);
    expect(query?.options.gcTime).toBe(PHOTO_URL_TTL_SECONDS * 1000);
  });

  it('la clave es de la cuenta: `[photos, cuenta, url, foto]`', async () => {
    const { result } = await mount();
    await waitFor(() => {
      expect(result.current.status).toBe('ready');
    });

    expect(client.getQueryData(['photos', USER, 'url', 'p-1'])).toBe(FRESH_URL);
  });

  it('otra foto vista antes no se vuelve a pedir mientras la URL sirve', async () => {
    client.setQueryData(photoUrlKey(USER, 'p-1'), OLD_URL, { updatedAt: Date.now() - 100_000 });

    const { result, seen } = await mount();

    expect(result.current).toEqual({ status: 'ready', url: OLD_URL });
    expect(seen).toEqual(['ready']);
    expect(signedUrl).not.toHaveBeenCalled();
  });
});

describe('usePhotoUrl · una URL que ya no sirve', () => {
  it('una URL leída hace más de lo que sirve NO se entrega: se pide otra y mientras tanto «cargando»', async () => {
    client.setQueryData(photoUrlKey(USER, 'p-1'), OLD_URL, {
      updatedAt: Date.now() - PHOTO_URL_STALE_MS - 1000,
    });

    const { result, urls } = await mount();

    await waitFor(() => {
      expect(result.current).toEqual({ status: 'ready', url: FRESH_URL });
    });
    expect(signedUrl).toHaveBeenCalledTimes(1);
    // En ningún momento se pintó la URL vieja.
    expect(urls).not.toContain(OLD_URL);
  });

  it('justo en el límite de lo que sirve tampoco se entrega', async () => {
    client.setQueryData(photoUrlKey(USER, 'p-1'), OLD_URL, {
      updatedAt: Date.now() - PHOTO_URL_STALE_MS,
    });

    const { result, urls } = await mount();

    await waitFor(() => {
      expect(result.current.status).toBe('ready');
    });
    expect(urls).not.toContain(OLD_URL);
  });
});

describe('usePhotoUrl · al volver la red', () => {
  it('una foto ya pintada no pide otra URL aunque la suya haya envejecido con la red caída', async () => {
    const T = 1_800_000_000_000;
    const now = jest.spyOn(Date, 'now').mockReturnValue(T);
    try {
      client.setQueryData(photoUrlKey(USER, 'p-1'), OLD_URL, { updatedAt: T - 1000 });
      const { result } = await mount();
      expect(result.current).toEqual({ status: 'ready', url: OLD_URL });

      // Pasa más de lo que sirve la URL y la red se va y vuelve.
      now.mockReturnValue(T + PHOTO_URL_STALE_MS + 60_000);
      await act(async () => {
        onlineManager.setOnline(false);
        await Promise.resolve();
      });
      await act(async () => {
        onlineManager.setOnline(true);
        await Promise.resolve();
      });

      expect(signedUrl).not.toHaveBeenCalled();
      expect(result.current).toEqual({ status: 'ready', url: OLD_URL });
    } finally {
      now.mockRestore();
    }
  });

  it('una foto cuya URL no se llegó a leer se vuelve a pedir sola al volver la red', async () => {
    signedUrl.mockRejectedValueOnce(new AppError('server'));
    const { result } = await mount();
    await waitFor(() => {
      expect(result.current.status).toBe('failed');
    });

    await act(async () => {
      onlineManager.setOnline(false);
      await Promise.resolve();
    });
    await act(async () => {
      onlineManager.setOnline(true);
      await Promise.resolve();
    });

    await waitFor(() => {
      expect(result.current).toEqual({ status: 'ready', url: FRESH_URL });
    });
    expect(signedUrl).toHaveBeenCalledTimes(2);
  });
});

describe('usePhotoUrl · cuando falla', () => {
  it('un fallo da «fallida» con el código de su error, sin el mensaje del servidor', async () => {
    signedUrl.mockRejectedValue(new AppError('forbidden'));

    const { result } = await mount();

    await waitFor(() => {
      expect(result.current.status).toBe('failed');
    });
    expect(result.current).toMatchObject({ status: 'failed', code: 'forbidden' });
  });

  it('un error que no es de la app se traduce a un código del catálogo', async () => {
    signedUrl.mockRejectedValue(new TypeError('Network request failed'));

    const { result } = await mount();

    await waitFor(() => {
      expect(result.current.status).toBe('failed');
    });
    expect(result.current).toMatchObject({ status: 'failed', code: 'network' });
  });

  it('«reintentar» pide otra URL y, si llega, pasa a «lista»', async () => {
    signedUrl.mockRejectedValueOnce(new AppError('server'));
    const { result } = await mount();
    await waitFor(() => {
      expect(result.current.status).toBe('failed');
    });

    await act(async () => {
      if (result.current.status === 'failed') {
        result.current.retry();
      }
      await Promise.resolve();
    });

    await waitFor(() => {
      expect(result.current).toEqual({ status: 'ready', url: FRESH_URL });
    });
    expect(signedUrl).toHaveBeenCalledTimes(2);
  });

  it('sin conexión y sin URL leída es «fallida» de red (no «cargando» sin fin) y sigue sola al volver', async () => {
    onlineManager.setOnline(false);

    const { result } = await mount();

    await waitFor(() => {
      expect(result.current).toMatchObject({ status: 'failed', code: 'network' });
    });
    expect(signedUrl).not.toHaveBeenCalled();

    await act(async () => {
      onlineManager.setOnline(true);
      await Promise.resolve();
    });

    await waitFor(() => {
      expect(result.current).toEqual({ status: 'ready', url: FRESH_URL });
    });
  });

  it('sin sesión no pide nada y se queda «cargando»', async () => {
    useSessionStore.getState().applySession(null);

    const { result } = await mount();

    expect(result.current.status).toBe('loading');
    expect(signedUrl).not.toHaveBeenCalled();
  });
});
