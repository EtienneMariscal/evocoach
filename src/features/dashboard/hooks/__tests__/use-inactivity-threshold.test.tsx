import { type QueryClient } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { AppError } from '@/core/errors';
import { createTestQueryClient, QueryTestProvider } from '@/core/query/test-utils';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';

import { dashboardRepository } from '../../data/dashboard-repository';
import { dashboardKey, inactivityThresholdKey } from '../dashboard-keys';
import { useInactivityThreshold, useSaveInactivityThreshold } from '../use-inactivity-threshold';

jest.mock('../../data/dashboard-repository', () => ({
  dashboardRepository: { read: jest.fn(), readThreshold: jest.fn(), saveThreshold: jest.fn() },
}));

const repository = jest.mocked(dashboardRepository);

let queryClient: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return <QueryTestProvider client={queryClient}>{children}</QueryTestProvider>;
}

async function signIn(id: string) {
  await act(async () => {
    useSessionStore.getState().applySession(fakeAuthSession(id));
  });
}

beforeEach(() => {
  queryClient = createTestQueryClient();
  useSessionStore.setState(LOADING_SESSION);
  repository.readThreshold.mockReset().mockResolvedValue(3);
  repository.saveThreshold.mockReset().mockImplementation((_userId, days) => Promise.resolve(days));
});

describe('useInactivityThreshold', () => {
  it('lee el umbral del profesional con sesión y lo guarda en su clave de la cuenta', async () => {
    await signIn('u-1');

    const { result } = await renderHook(() => useInactivityThreshold(), { wrapper });

    await waitFor(() => {
      expect(result.current.data).toBe(3);
    });
    expect(repository.readThreshold).toHaveBeenCalledTimes(1);
    expect(repository.readThreshold).toHaveBeenCalledWith('u-1');
    expect(queryClient.getQueryData(inactivityThresholdKey('u-1'))).toBe(3);
  });

  it('sin sesión no lee nada', async () => {
    const { result } = await renderHook(() => useInactivityThreshold(), { wrapper });

    await act(async () => {
      await Promise.resolve();
    });

    expect(result.current.data).toBeUndefined();
    expect(result.current.fetchStatus).toBe('idle');
    expect(repository.readThreshold).not.toHaveBeenCalled();
  });

  it('su clave no es la del panel: invalidar el panel no toca el umbral', () => {
    expect(inactivityThresholdKey('u-1')).not.toEqual(dashboardKey('u-1'));
    expect(inactivityThresholdKey('u-1').slice(0, 2)).toEqual(dashboardKey('u-1').slice(0, 2));
    expect(inactivityThresholdKey('u-1')).not.toEqual(inactivityThresholdKey('u-2'));
  });
});

describe('useSaveInactivityThreshold', () => {
  it('guarda con el id de la cuenta, deja lo que devolvió la base en la caché y marca el panel como desactualizado', async () => {
    await signIn('u-1');
    queryClient.setQueryData(inactivityThresholdKey('u-1'), 3);
    queryClient.setQueryData(dashboardKey('u-1'), []);
    repository.saveThreshold.mockResolvedValue(9);
    const { result } = await renderHook(() => useSaveInactivityThreshold(), { wrapper });

    let saved: unknown;
    await act(async () => {
      saved = await result.current.save(7);
    });

    expect(repository.saveThreshold).toHaveBeenCalledTimes(1);
    expect(repository.saveThreshold).toHaveBeenCalledWith('u-1', 7);
    expect(saved).toBe(9);
    expect(queryClient.getQueryData(inactivityThresholdKey('u-1'))).toBe(9);
    expect(queryClient.getQueryState(dashboardKey('u-1'))?.isInvalidated).toBe(true);
    expect(queryClient.getQueryState(inactivityThresholdKey('u-1'))?.isInvalidated).toBe(false);
  });

  it('no toca la caché de otra cuenta', async () => {
    await signIn('u-1');
    queryClient.setQueryData(dashboardKey('u-2'), []);
    queryClient.setQueryData(inactivityThresholdKey('u-2'), 4);
    const { result } = await renderHook(() => useSaveInactivityThreshold(), { wrapper });

    await act(async () => {
      await result.current.save(7);
    });

    expect(queryClient.getQueryState(dashboardKey('u-2'))?.isInvalidated).toBe(false);
    expect(queryClient.getQueryData(inactivityThresholdKey('u-2'))).toBe(4);
  });

  it('si falla, lanza el AppError y no toca ni la caché ni el panel', async () => {
    await signIn('u-1');
    queryClient.setQueryData(inactivityThresholdKey('u-1'), 3);
    queryClient.setQueryData(dashboardKey('u-1'), []);
    repository.saveThreshold.mockRejectedValue(new AppError('network'));
    const { result } = await renderHook(() => useSaveInactivityThreshold(), { wrapper });

    let error: unknown;
    await act(async () => {
      try {
        await result.current.save(7);
      } catch (caught) {
        error = caught;
      }
    });

    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).code).toBe('network');
    expect(queryClient.getQueryData(inactivityThresholdKey('u-1'))).toBe(3);
    expect(queryClient.getQueryState(dashboardKey('u-1'))?.isInvalidated).toBe(false);
  });

  it('sin sesión se rechaza con «auth» y no llama al repositorio', async () => {
    const { result } = await renderHook(() => useSaveInactivityThreshold(), { wrapper });

    let error: unknown;
    await act(async () => {
      try {
        await result.current.save(7);
      } catch (caught) {
        error = caught;
      }
    });

    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).code).toBe('auth');
    expect(repository.saveThreshold).not.toHaveBeenCalled();
  });

  it('mientras guarda, isPending es verdadero', async () => {
    await signIn('u-1');
    let finish: (days: number) => void = () => undefined;
    repository.saveThreshold.mockReturnValue(
      new Promise<number>((resolve) => {
        finish = resolve;
      }),
    );
    const { result } = await renderHook(() => useSaveInactivityThreshold(), { wrapper });
    expect(result.current.isPending).toBe(false);

    let pending: Promise<number> = Promise.resolve(0);
    await act(async () => {
      pending = result.current.save(7);
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(result.current.isPending).toBe(true);
    });

    await act(async () => {
      finish(7);
      await pending;
    });
    await waitFor(() => {
      expect(result.current.isPending).toBe(false);
    });
  });
});
