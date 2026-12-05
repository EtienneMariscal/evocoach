import type { QueryClient } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { AppError } from '@/core/errors';
import { createTestQueryClient, QueryTestProvider } from '@/core/query/test-utils';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';

import { todayRepository } from '../../data/today-repository';
import type { TodayPlan } from '../../domain/today-plan';
import { todayPlanKey, useTodayPlan } from '../use-today-plan';

jest.mock('../../data/today-repository', () => ({
  todayRepository: { activeDiet: jest.fn() },
}));

const repo = jest.mocked(todayRepository);

let client: QueryClient;

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryTestProvider client={client}>{children}</QueryTestProvider>
);

const PLAN: TodayPlan = {
  id: 'plan-1',
  name: 'Definición',
  startsOn: null,
  publishedOn: '2026-12-05',
  days: [],
};

beforeEach(() => {
  client = createTestQueryClient();
  repo.activeDiet.mockReset();
  useSessionStore.setState(LOADING_SESSION);
});

describe('todayPlanKey', () => {
  it('lleva la cuenta: dos cuentas no comparten la consulta', () => {
    expect(todayPlanKey('cli-1')).toEqual(['today', 'cli-1', 'active-diet']);
    expect(todayPlanKey('cli-1')).not.toEqual(todayPlanKey('cli-2'));
  });
});

describe('useTodayPlan', () => {
  it('sin sesión no consulta nada', async () => {
    useSessionStore.getState().applySession(null);

    const { result } = await renderHook(() => useTodayPlan(), { wrapper });

    expect(result.current.data).toBeUndefined();
    expect(repo.activeDiet).not.toHaveBeenCalled();
  });

  it('pide la dieta vigente de ESA cuenta y la devuelve', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    repo.activeDiet.mockResolvedValue(PLAN);

    const { result } = await renderHook(() => useTodayPlan(), { wrapper });

    await waitFor(() => {
      expect(result.current.data).toEqual(PLAN);
    });
    expect(repo.activeDiet).toHaveBeenCalledTimes(1);
    expect(repo.activeDiet).toHaveBeenCalledWith('cli-1');
    expect(client.getQueryData(todayPlanKey('cli-1'))).toEqual(PLAN);
  });

  it('sin dieta vigente el dato es null (no «sin cargar»)', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    repo.activeDiet.mockResolvedValue(null);

    const { result } = await renderHook(() => useTodayPlan(), { wrapper });

    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });
    expect(result.current.data).toBeNull();
  });

  it('un fallo queda en la consulta con su AppError', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    repo.activeDiet.mockRejectedValue(new AppError('network'));

    const { result } = await renderHook(() => useTodayPlan(), { wrapper });

    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });
    expect(result.current.error).toMatchObject({ code: 'network' });
  });
});
