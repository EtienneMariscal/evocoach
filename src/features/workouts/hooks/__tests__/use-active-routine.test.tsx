import type { QueryClient } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { AppError } from '@/core/errors';
import { createTestQueryClient, QueryTestProvider } from '@/core/query/test-utils';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';

import { routineRepository } from '../../data/routine-repository';
import type { WorkoutPlan } from '../../domain/routine';
import { activeRoutineKey, useActiveRoutine } from '../use-active-routine';

jest.mock('../../data/routine-repository', () => ({
  routineRepository: { activeRoutine: jest.fn() },
}));

const repo = jest.mocked(routineRepository);

let client: QueryClient;

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryTestProvider client={client}>{children}</QueryTestProvider>
);

const PLAN: WorkoutPlan = {
  id: 'plan-1',
  name: 'Fuerza',
  startsOn: null,
  publishedOn: '2026-12-01',
  days: [],
};

beforeEach(() => {
  client = createTestQueryClient();
  repo.activeRoutine.mockReset();
  useSessionStore.setState(LOADING_SESSION);
});

describe('activeRoutineKey', () => {
  it('lleva la familia y la cuenta: dos cuentas no comparten la consulta', () => {
    expect(activeRoutineKey('cli-1')).toEqual(['workouts', 'cli-1', 'active-routine']);
    expect(activeRoutineKey('cli-1')).not.toEqual(activeRoutineKey('cli-2'));
  });
});

describe('useActiveRoutine', () => {
  it('sin sesión no consulta nada', async () => {
    useSessionStore.getState().applySession(null);

    const { result } = await renderHook(() => useActiveRoutine(), { wrapper });

    expect(result.current.data).toBeUndefined();
    expect(repo.activeRoutine).not.toHaveBeenCalled();
  });

  it('pide la rutina vigente de ESA cuenta y la devuelve', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    repo.activeRoutine.mockResolvedValue(PLAN);

    const { result } = await renderHook(() => useActiveRoutine(), { wrapper });

    await waitFor(() => {
      expect(result.current.data).toEqual(PLAN);
    });
    expect(repo.activeRoutine).toHaveBeenCalledTimes(1);
    expect(repo.activeRoutine).toHaveBeenCalledWith('cli-1');
    expect(client.getQueryData(activeRoutineKey('cli-1'))).toEqual(PLAN);
  });

  it('sin rutina vigente el dato es null (no «sin cargar»)', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    repo.activeRoutine.mockResolvedValue(null);

    const { result } = await renderHook(() => useActiveRoutine(), { wrapper });

    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });
    expect(result.current.data).toBeNull();
  });

  it('un fallo queda en la consulta con su AppError', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    repo.activeRoutine.mockRejectedValue(new AppError('network'));

    const { result } = await renderHook(() => useActiveRoutine(), { wrapper });

    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });
    expect(result.current.error).toMatchObject({ code: 'network' });
  });
});
