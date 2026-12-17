import type { QueryClient } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { AppError } from '@/core/errors';
import { createTestQueryClient, QueryTestProvider } from '@/core/query/test-utils';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';

import { photoConsentRepository } from '../../data/photo-consent-repository';
import { photoConsentKey } from '../photos-keys';
import { useGrantPhotoConsent, usePhotoConsent } from '../use-photo-consent';

jest.mock('../../data/photo-consent-repository', () => ({
  photoConsentRepository: { isGranted: jest.fn(), grant: jest.fn() },
}));

const repo = jest.mocked(photoConsentRepository);

let client: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return <QueryTestProvider client={client}>{children}</QueryTestProvider>;
}

beforeEach(() => {
  client = createTestQueryClient();
  repo.isGranted.mockReset().mockResolvedValue(false);
  repo.grant.mockReset().mockResolvedValue(undefined);
  useSessionStore.setState(LOADING_SESSION);
});

afterEach(() => {
  client.clear();
});

describe('usePhotoConsent', () => {
  it('lee si la cuenta ha dado el consentimiento de las fotos', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('u-1'));
    repo.isGranted.mockResolvedValue(true);

    const { result } = await renderHook(() => usePhotoConsent(), { wrapper });

    await waitFor(() => {
      expect(result.current.data).toBe(true);
    });
    expect(repo.isGranted).toHaveBeenCalledWith('u-1');
  });

  it('sin sesión no consulta nada', async () => {
    const { result } = await renderHook(() => usePhotoConsent(), { wrapper });

    expect(result.current.data).toBeUndefined();
    expect(repo.isGranted).not.toHaveBeenCalled();
  });
});

describe('useGrantPhotoConsent', () => {
  it('concede el consentimiento y deja la caché en «concedido» sin releer', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('u-1'));
    client.setQueryData(photoConsentKey('u-1'), false);
    const { result } = await renderHook(() => useGrantPhotoConsent(), { wrapper });

    await act(async () => {
      await result.current.grant();
    });

    expect(repo.grant).toHaveBeenCalledTimes(1);
    expect(client.getQueryData(photoConsentKey('u-1'))).toBe(true);
    expect(repo.isGranted).not.toHaveBeenCalled();
  });

  it('si el servidor falla, lanza su error y la caché no cambia', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('u-1'));
    client.setQueryData(photoConsentKey('u-1'), false);
    repo.grant.mockRejectedValue(new AppError('server'));
    const { result } = await renderHook(() => useGrantPhotoConsent(), { wrapper });

    await act(async () => {
      await expect(result.current.grant()).rejects.toMatchObject({ code: 'server' });
    });

    expect(client.getQueryData(photoConsentKey('u-1'))).toBe(false);
  });

  it('sin sesión no llega a pedir nada al servidor: falla con auth', async () => {
    const { result } = await renderHook(() => useGrantPhotoConsent(), { wrapper });

    await act(async () => {
      await expect(result.current.grant()).rejects.toMatchObject({ code: 'auth' });
    });

    expect(repo.grant).not.toHaveBeenCalled();
  });
});
