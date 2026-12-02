import { QueryClient } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { createTestQueryClient, QueryTestProvider } from '@/core/query/test-utils';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';

import { onboardingRepository } from '../../data/onboarding-repository';
import { OnboardingError } from '../../domain/onboarding-error';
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
    repo.readState.mockRejectedValueOnce(new OnboardingError('forbidden'));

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

  it('una excepción que no es OnboardingError es unknown', async () => {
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

  it('solo reintenta solo los fallos de red', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('u-1'));
    // Con los reintentos de la app (la consulta decide cuáles) y sin esperas ni temporizadores de limpieza.
    const retrying = new QueryClient({
      defaultOptions: { queries: { retryDelay: 0, gcTime: Infinity } },
    });
    repo.readState
      .mockRejectedValueOnce(new OnboardingError('network'))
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
});
