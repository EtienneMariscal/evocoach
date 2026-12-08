import type { QueryClient } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { createTestQueryClient, QueryTestProvider } from '@/core/query/test-utils';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';

import { workoutSessionsRepository } from '../../data/workout-sessions-repository';
import type { WorkoutHistoryEntry } from '../../domain/history';
import { useCompletedWorkoutDays, useWorkoutHistory } from '../use-workout-history';
import { allCompletedDaysKey, completedDaysKey, workoutHistoryKey } from '../workout-keys';

jest.mock('../../data/workout-sessions-repository', () => ({
  workoutSessionsRepository: { history: jest.fn(), completedDays: jest.fn() },
}));

const repo = jest.mocked(workoutSessionsRepository);

let client: QueryClient;

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryTestProvider client={client}>{children}</QueryTestProvider>
);

const HISTORY: readonly WorkoutHistoryEntry[] = [
  {
    id: 'log-1',
    planDayId: 'day-1',
    localDate: '2026-12-08',
    startedAt: '2026-12-08T09:00:00.000Z',
    finishedAt: '2026-12-08T09:45:00.000Z',
    setCount: 12,
  },
];

beforeEach(() => {
  client = createTestQueryClient();
  repo.history.mockReset();
  repo.completedDays.mockReset();
  useSessionStore.setState(LOADING_SESSION);
});

describe('la clave del historial', () => {
  it('lleva la familia y la cuenta: dos cuentas no comparten consulta', () => {
    expect(workoutHistoryKey('cli-1')).toEqual(['workouts', 'cli-1', 'history']);
    expect(workoutHistoryKey('cli-1')).not.toEqual(workoutHistoryKey('cli-2'));
  });
});

describe('useWorkoutHistory', () => {
  it('pide el historial de ESA cuenta y lo deja en su clave', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    repo.history.mockResolvedValue(HISTORY);

    const { result } = await renderHook(() => useWorkoutHistory(), { wrapper });

    await waitFor(() => {
      expect(result.current.data).toEqual(HISTORY);
    });
    expect(repo.history).toHaveBeenCalledWith('cli-1');
    expect(client.getQueryData(workoutHistoryKey('cli-1'))).toEqual(HISTORY);
  });

  it('sin sesión no consulta nada', async () => {
    useSessionStore.getState().applySession(null);

    await renderHook(() => useWorkoutHistory(), { wrapper });

    expect(repo.history).not.toHaveBeenCalled();
  });

  it('el fallo de la lectura sale tal cual, sin datos', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    const failure = new Error('forbidden');
    repo.history.mockRejectedValue(failure);

    const { result } = await renderHook(() => useWorkoutHistory(), { wrapper });

    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });
    expect(result.current.data).toBeUndefined();
    expect(result.current.error).toBe(failure);
  });
});

describe('useCompletedWorkoutDays', () => {
  const DAYS = ['2026-12-02', '2026-12-02', '2026-12-05'];

  it('la clave lleva la cuenta y el rango, y cuelga del prefijo de todos los rangos', () => {
    expect(completedDaysKey('cli-1', '2026-12-01', '2026-12-08')).toEqual([
      'workouts',
      'cli-1',
      'completed-days',
      '2026-12-01',
      '2026-12-08',
    ]);
    expect(completedDaysKey('cli-1', '2026-12-01', '2026-12-08')).not.toEqual(
      completedDaysKey('cli-2', '2026-12-01', '2026-12-08'),
    );
    expect(completedDaysKey('cli-1', '2026-12-01', '2026-12-08').slice(0, 3)).toEqual(
      allCompletedDaysKey('cli-1'),
    );
    expect(allCompletedDaysKey('cli-1')).toEqual(['workouts', 'cli-1', 'completed-days']);
  });

  it('pide los días de ESA cuenta en ESE rango y los deja en su clave', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    repo.completedDays.mockResolvedValue(DAYS);

    const { result } = await renderHook(() => useCompletedWorkoutDays('2026-12-01', '2026-12-08'), {
      wrapper,
    });

    await waitFor(() => {
      expect(result.current.data).toEqual(DAYS);
    });
    expect(repo.completedDays).toHaveBeenCalledWith('cli-1', '2026-12-01', '2026-12-08');
    expect(client.getQueryData(completedDaysKey('cli-1', '2026-12-01', '2026-12-08'))).toEqual(
      DAYS,
    );
  });

  it('sin sesión no consulta nada', async () => {
    useSessionStore.getState().applySession(null);

    await renderHook(() => useCompletedWorkoutDays('2026-12-01', '2026-12-08'), { wrapper });

    expect(repo.completedDays).not.toHaveBeenCalled();
  });
});
