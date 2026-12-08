import type { QueryClient } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { createTestQueryClient, QueryTestProvider } from '@/core/query/test-utils';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';

import { workoutSessionsRepository } from '../../data/workout-sessions-repository';
import type { WorkoutHistoryEntry } from '../../domain/history';
import { useClientWorkoutHistory } from '../use-client-workouts';
import { clientWorkoutHistoryKey, workoutHistoryKey } from '../workout-keys';

jest.mock('../../data/workout-sessions-repository', () => ({
  workoutSessionsRepository: { history: jest.fn() },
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
  useSessionStore.setState(LOADING_SESSION);
});

describe('la clave de los entrenos que lee el profesional (T5.10)', () => {
  it('lleva la familia, la cuenta del PROFESIONAL y el cliente', () => {
    expect(clientWorkoutHistoryKey('pro-1', 'cli-1')).toEqual([
      'workouts',
      'pro-1',
      'client',
      'cli-1',
      'history',
    ]);
  });

  it('dos clientes o dos profesionales no comparten consulta, ni se confunde con el historial propio', () => {
    expect(clientWorkoutHistoryKey('pro-1', 'cli-1')).not.toEqual(
      clientWorkoutHistoryKey('pro-1', 'cli-2'),
    );
    expect(clientWorkoutHistoryKey('pro-1', 'cli-1')).not.toEqual(
      clientWorkoutHistoryKey('pro-2', 'cli-1'),
    );
    expect(clientWorkoutHistoryKey('pro-1', 'cli-1')).not.toEqual(workoutHistoryKey('cli-1'));
    expect(clientWorkoutHistoryKey('pro-1', 'cli-1').slice(0, 3)).not.toEqual(
      workoutHistoryKey('pro-1'),
    );
  });
});

describe('useClientWorkoutHistory', () => {
  it('pide los entrenos del CLIENTE (no los de la sesión) y los deja en la clave del profesional', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('pro-1'));
    repo.history.mockResolvedValue(HISTORY);

    const { result } = await renderHook(() => useClientWorkoutHistory('cli-1'), { wrapper });

    await waitFor(() => {
      expect(result.current.data).toEqual(HISTORY);
    });
    expect(repo.history).toHaveBeenCalledWith('cli-1');
    expect(client.getQueryData(clientWorkoutHistoryKey('pro-1', 'cli-1'))).toEqual(HISTORY);
    // Nada en la clave del historial propio: lo ajeno no se mezcla con lo propio.
    expect(client.getQueryData(workoutHistoryKey('cli-1'))).toBeUndefined();
    expect(client.getQueryData(workoutHistoryKey('pro-1'))).toBeUndefined();
  });

  it('sin sesión no consulta nada', async () => {
    useSessionStore.getState().applySession(null);

    await renderHook(() => useClientWorkoutHistory('cli-1'), { wrapper });

    expect(repo.history).not.toHaveBeenCalled();
  });

  it('el fallo de la lectura sale tal cual, sin datos', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('pro-1'));
    const failure = new Error('forbidden');
    repo.history.mockRejectedValue(failure);

    const { result } = await renderHook(() => useClientWorkoutHistory('cli-1'), { wrapper });

    await waitFor(() => {
      expect(result.current.error).toBe(failure);
    });
    expect(result.current.data).toBeUndefined();
  });
});
