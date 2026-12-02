import { onlineManager, QueryClient } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { AppError, shouldRetry } from '@/core/errors';
import { createTestQueryClient, QueryTestProvider } from '@/core/query/test-utils';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';

import { onboardingRepository } from '../../data/onboarding-repository';
import { onboardingStateKey, useOnboardingState } from '../use-onboarding-state';

jest.mock('../../data/onboarding-repository', () => ({
  onboardingRepository: {
    readState: jest.fn(),
    previewInvitation: jest.fn(),
    completeOnboarding: jest.fn(),
    recordConsent: jest.fn(),
  },
}));

const repo = jest.mocked(onboardingRepository);
let client: QueryClient;

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryTestProvider client={client}>{children}</QueryTestProvider>
);

beforeEach(() => {
  client = createTestQueryClient();
  repo.readState.mockReset();
  useSessionStore.setState(LOADING_SESSION);
});

afterEach(() => {
  onlineManager.setOnline(true);
});

describe('useOnboardingState', () => {
  it('sin sesión es signed-out y no lee nada', async () => {
    useSessionStore.getState().applySession(null);

    const { result } = await renderHook(() => useOnboardingState(), { wrapper });

    expect(result.current.status).toBe('signed-out');
    expect(repo.readState).not.toHaveBeenCalled();
  });

  it('mientras lee el perfil está loading', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('u-1'));
    repo.readState.mockReturnValue(new Promise(() => undefined));

    const { result } = await renderHook(() => useOnboardingState(), { wrapper });

    expect(result.current.status).toBe('loading');
    expect(repo.readState).toHaveBeenCalledWith('u-1');
  });

  it('sin el alta completa es needed, con el rol que haya', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('u-1'));
    repo.readState.mockResolvedValue({ completed: false, role: null });

    const { result } = await renderHook(() => useOnboardingState(), { wrapper });

    await waitFor(() => {
      expect(result.current.status).toBe('needed');
    });
    expect(result.current.state).toEqual({ completed: false, role: null });
  });

  it('con el alta completa es done y lleva el rol', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('u-1'));
    repo.readState.mockResolvedValue({ completed: true, role: 'client' });

    const { result } = await renderHook(() => useOnboardingState(), { wrapper });

    await waitFor(() => {
      expect(result.current.status).toBe('done');
    });
    expect(result.current.state).toEqual({ completed: true, role: 'client' });
  });

  it('un fallo es error con su código, y retry vuelve a leer', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('u-1'));
    repo.readState.mockRejectedValueOnce(new AppError('forbidden'));

    const { result } = await renderHook(() => useOnboardingState(), { wrapper });

    await waitFor(() => {
      expect(result.current.status).toBe('error');
    });
    expect(result.current.errorCode).toBe('forbidden');

    repo.readState.mockResolvedValue({ completed: true, role: 'professional' });
    await act(async () => {
      result.current.retry();
    });

    await waitFor(() => {
      expect(result.current.status).toBe('done');
    });
    expect(result.current.errorCode).toBeNull();
  });

  it('una excepción que no es AppError es unknown', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('u-1'));
    repo.readState.mockRejectedValue(new Error('detalle interno'));

    const { result } = await renderHook(() => useOnboardingState(), { wrapper });

    await waitFor(() => {
      expect(result.current.status).toBe('error');
    });
    expect(result.current.errorCode).toBe('unknown');
  });

  it('el estado se guarda por usuario: otra cuenta no hereda el de la anterior', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('u-1'));
    client.setQueryData(onboardingStateKey('u-1'), { completed: true, role: 'client' });
    repo.readState.mockReturnValue(new Promise(() => undefined));

    const { result } = await renderHook(() => useOnboardingState(), { wrapper });
    expect(result.current.status).toBe('done');

    await act(async () => {
      useSessionStore.getState().applySession(fakeAuthSession('u-2'));
    });

    expect(result.current.status).toBe('loading');
    expect(repo.readState).toHaveBeenCalledWith('u-2');
  });

  it('con la política de reintentos de la app, un fallo de red se reintenta', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('u-1'));
    // La política de la app (`shouldRetry`), sin esperas ni temporizadores de limpieza.
    const retrying = new QueryClient({
      defaultOptions: { queries: { retry: shouldRetry, retryDelay: 0, gcTime: Infinity } },
    });
    repo.readState
      .mockRejectedValueOnce(new AppError('network'))
      .mockResolvedValue({ completed: false, role: null });

    const { result } = await renderHook(() => useOnboardingState(), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryTestProvider client={retrying}>{children}</QueryTestProvider>
      ),
    });

    await waitFor(() => {
      expect(result.current.status).toBe('needed');
    });
    expect(repo.readState).toHaveBeenCalledTimes(2);
  });

  it('sin red y sin datos no se queda cargando: es un error de red, y se recupera solo al volver', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('u-1'));
    onlineManager.setOnline(false);
    // Como el cliente de la app: el primer intento se hace aunque no haya red y el reintento espera a que vuelva.
    const offlineFirst = new QueryClient({
      defaultOptions: {
        queries: {
          retry: shouldRetry,
          retryDelay: 0,
          gcTime: Infinity,
          networkMode: 'offlineFirst',
        },
      },
    });
    repo.readState
      .mockRejectedValueOnce(new AppError('network'))
      .mockResolvedValue({ completed: true, role: 'client' });

    const { result } = await renderHook(() => useOnboardingState(), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryTestProvider client={offlineFirst}>{children}</QueryTestProvider>
      ),
    });

    await waitFor(() => {
      expect(result.current.status).toBe('error');
    });
    expect(result.current.errorCode).toBe('network');
    expect(repo.readState).toHaveBeenCalledTimes(1);

    await act(async () => {
      onlineManager.setOnline(true);
    });

    await waitFor(() => {
      expect(result.current.status).toBe('done');
    });
    expect(result.current.errorCode).toBeNull();
    expect(repo.readState).toHaveBeenCalledTimes(2);
  });

  it('con esa política, un fallo de permisos no se reintenta', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('u-1'));
    const retrying = new QueryClient({
      defaultOptions: { queries: { retry: shouldRetry, retryDelay: 0, gcTime: Infinity } },
    });
    repo.readState.mockRejectedValue(new AppError('forbidden'));

    const { result } = await renderHook(() => useOnboardingState(), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryTestProvider client={retrying}>{children}</QueryTestProvider>
      ),
    });

    await waitFor(() => {
      expect(result.current.status).toBe('error');
    });
    expect(result.current.errorCode).toBe('forbidden');
    expect(repo.readState).toHaveBeenCalledTimes(1);
  });
});
