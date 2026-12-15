import { onlineManager, type QueryClient } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { AppError } from '@/core/errors';
import { createQueryClient } from '@/core/query/query-client';
import { createTestQueryClient, QueryTestProvider } from '@/core/query/test-utils';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';

import { photoAccessRepository } from '../../data/photo-access-repository';
import { photoAccessKey } from '../photos-keys';
import {
  usePhotoAccessUrl,
  useRefreshPhotoAccessUrl,
  type PhotoAccessUrl,
} from '../use-photo-access-url';

jest.mock('../../data/photo-access-repository', () => ({
  photoAccessRepository: { signedUrl: jest.fn() },
}));

const signedUrl = jest.mocked(photoAccessRepository.signedUrl);

const PRO = 'pro-1';
const PHOTO_ID = 'p-1';
const FIRST_URL = 'https://storage.test/sign/primera?token=1';
const SECOND_URL = 'https://storage.test/sign/segunda?token=2';

let client: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return <QueryTestProvider client={client}>{children}</QueryTestProvider>;
}

/** Monta el hook y apunta lo que dio en CADA render, no solo lo último. */
async function mount(photoId = PHOTO_ID) {
  const seen: PhotoAccessUrl['status'][] = [];
  const urls: (string | undefined)[] = [];
  const view = await renderHook(
    () => {
      const result = usePhotoAccessUrl(photoId);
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
  signedUrl.mockReset().mockResolvedValue(FIRST_URL);
  useSessionStore.setState(LOADING_SESSION);
  useSessionStore.getState().applySession(fakeAuthSession(PRO));
});

afterEach(() => {
  client.clear();
  onlineManager.setOnline(true);
  useSessionStore.setState(LOADING_SESSION);
});

describe('usePhotoAccessUrl · cada apertura es un acceso', () => {
  it('pide la URL de ESA foto una vez y pasa de «cargando» a «lista»', async () => {
    const { result, seen } = await mount();

    expect(result.current.status).toBe('loading');
    await waitFor(() => {
      expect(result.current).toEqual({ status: 'ready', url: FIRST_URL });
    });
    expect(signedUrl).toHaveBeenCalledTimes(1);
    expect(signedUrl).toHaveBeenCalledWith(PHOTO_ID);
    expect(seen[0]).toBe('loading');
  });

  it('volver a abrir la foto pide otra URL (otro acceso) y nunca enseña la de la apertura anterior', async () => {
    const first = await mount();
    await waitFor(() => {
      expect(first.result.current.status).toBe('ready');
    });
    await first.unmount();
    signedUrl.mockResolvedValue(SECOND_URL);

    const second = await mount();

    await waitFor(() => {
      expect(second.result.current).toEqual({ status: 'ready', url: SECOND_URL });
    });
    expect(signedUrl).toHaveBeenCalledTimes(2);
    // En ningún render de la segunda apertura se pintó la URL de la primera.
    expect(second.urls).not.toContain(FIRST_URL);
  });

  it('dos fotos distintas son dos accesos distintos', async () => {
    signedUrl.mockImplementation((photoId) => Promise.resolve(`https://storage.test/${photoId}`));

    const first = await mount('p-1');
    const second = await mount('p-2');

    await waitFor(() => {
      expect(first.result.current).toEqual({ status: 'ready', url: 'https://storage.test/p-1' });
      expect(second.result.current).toEqual({ status: 'ready', url: 'https://storage.test/p-2' });
    });
    expect(signedUrl).toHaveBeenCalledTimes(2);
  });

  it('la consulta no se persiste y se olvida de la memoria al caducar la URL (60 s)', async () => {
    const { result } = await mount();
    await waitFor(() => {
      expect(result.current.status).toBe('ready');
    });

    const query = client
      .getQueryCache()
      .find({ queryKey: photoAccessKey(PRO, PHOTO_ID), exact: true });
    expect(query?.meta).toEqual({ persist: false });
    expect(query?.options.gcTime).toBe(60_000);
    expect(query?.observers[0]?.options.staleTime).toBe(0);
  });

  it('la clave es de la cuenta: `[photos, cuenta, access, foto]`', async () => {
    const { result } = await mount();
    await waitFor(() => {
      expect(result.current.status).toBe('ready');
    });

    expect(client.getQueryData(['photos', PRO, 'access', PHOTO_ID])).toBe(FIRST_URL);
  });

  it('al volver la red NO vuelve a pedir una URL ya leída (sería otro acceso registrado)', async () => {
    const { result } = await mount();
    await waitFor(() => {
      expect(result.current.status).toBe('ready');
    });

    await act(async () => {
      onlineManager.setOnline(false);
      await Promise.resolve();
    });
    await act(async () => {
      onlineManager.setOnline(true);
      await Promise.resolve();
    });

    expect(signedUrl).toHaveBeenCalledTimes(1);
    expect(result.current).toEqual({ status: 'ready', url: FIRST_URL });
  });

  it('volver a abrir la foto sin conexión, con la URL de la apertura anterior aún en memoria, es un fallo de red (no «cargando» sin fin)', async () => {
    const first = await mount();
    await waitFor(() => {
      expect(first.result.current.status).toBe('ready');
    });
    await first.unmount();
    onlineManager.setOnline(false);

    const second = await mount();

    await waitFor(() => {
      expect(second.result.current).toMatchObject({ status: 'failed', code: 'network' });
    });
    expect(second.urls).not.toContain(FIRST_URL);
    expect(signedUrl).toHaveBeenCalledTimes(1);
  });

  it('volver a abrir la foto tras una relectura fallida dice «cargando» mientras pide otra URL, no el error viejo', async () => {
    const first = await mount();
    await waitFor(() => {
      expect(first.result.current.status).toBe('ready');
    });
    signedUrl.mockRejectedValueOnce(new AppError('server'));
    await act(async () => {
      await client.invalidateQueries({ queryKey: photoAccessKey(PRO, PHOTO_ID) });
    });
    expect(client.getQueryState(photoAccessKey(PRO, PHOTO_ID))?.status).toBe('error');
    await first.unmount();
    signedUrl.mockReturnValue(new Promise(() => undefined));

    const second = await mount();

    expect(second.result.current.status).toBe('loading');
    expect(second.seen).not.toContain('failed');
    expect(signedUrl).toHaveBeenCalledTimes(3);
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
      expect(result.current).toEqual({ status: 'ready', url: FIRST_URL });
    });
    expect(signedUrl).toHaveBeenCalledTimes(1);
  });

  it('sin sesión no pide nada y se queda «cargando»', async () => {
    useSessionStore.getState().applySession(null);

    const { result } = await mount();

    expect(result.current.status).toBe('loading');
    expect(signedUrl).not.toHaveBeenCalled();
  });
});

describe('usePhotoAccessUrl · cuando falla', () => {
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

  it('un fallo no se reintenta solo: cada intento que llega al servidor deja un acceso', async () => {
    // Con el cliente de la app (reintenta lo pasajero), no con el de pruebas (no reintenta nada).
    client = createQueryClient();
    signedUrl.mockRejectedValue(new AppError('server'));

    const { result } = await mount();

    await waitFor(() => {
      expect(result.current.status).toBe('failed');
    });
    expect(signedUrl).toHaveBeenCalledTimes(1);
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
      expect(result.current).toEqual({ status: 'ready', url: FIRST_URL });
    });
    expect(signedUrl).toHaveBeenCalledTimes(2);
  });

  it('una URL de una apertura anterior no tapa un fallo de esta', async () => {
    const first = await mount();
    await waitFor(() => {
      expect(first.result.current.status).toBe('ready');
    });
    await first.unmount();
    signedUrl.mockRejectedValue(new AppError('forbidden'));

    const second = await mount();

    await waitFor(() => {
      expect(second.result.current.status).toBe('failed');
    });
    expect(second.result.current).toMatchObject({ code: 'forbidden' });
    expect(second.urls).not.toContain(FIRST_URL);
  });
});

describe('useRefreshPhotoAccessUrl', () => {
  it('pide otra URL a la función (un acceso nuevo) y la imagen recibe la nueva', async () => {
    const { result } = await mount();
    await waitFor(() => {
      expect(result.current).toEqual({ status: 'ready', url: FIRST_URL });
    });
    signedUrl.mockResolvedValue(SECOND_URL);
    const refresh = await renderHook(() => useRefreshPhotoAccessUrl(PHOTO_ID), { wrapper });

    await act(async () => {
      refresh.result.current();
      await Promise.resolve();
    });

    await waitFor(() => {
      expect(result.current).toEqual({ status: 'ready', url: SECOND_URL });
    });
    expect(signedUrl).toHaveBeenCalledTimes(2);
  });

  it('refresca solo la foto que se le dice', async () => {
    signedUrl.mockImplementation((photoId) => Promise.resolve(`https://storage.test/${photoId}`));
    const other = await mount('p-2');
    await waitFor(() => {
      expect(other.result.current.status).toBe('ready');
    });
    const refresh = await renderHook(() => useRefreshPhotoAccessUrl('p-1'), { wrapper });

    await act(async () => {
      refresh.result.current();
      await Promise.resolve();
    });

    expect(signedUrl).toHaveBeenCalledTimes(1);
    expect(signedUrl).not.toHaveBeenCalledWith('p-1');
  });

  it('sin sesión no hace nada', async () => {
    useSessionStore.getState().applySession(null);
    const refresh = await renderHook(() => useRefreshPhotoAccessUrl(PHOTO_ID), { wrapper });

    await act(async () => {
      refresh.result.current();
      await Promise.resolve();
    });

    expect(signedUrl).not.toHaveBeenCalled();
  });
});
