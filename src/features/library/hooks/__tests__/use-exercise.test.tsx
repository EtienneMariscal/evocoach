import type { QueryClient } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { AppError } from '@/core/errors';
import { createTestQueryClient, QueryTestProvider } from '@/core/query/test-utils';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';

import { exercisesRepository } from '../../data/exercises-repository';
import type { Exercise } from '../../domain/exercise';
import type { ExerciseInput } from '../../domain/exercise-form';
import { exerciseKey, exercisesKey } from '../library-keys';
import { useExercise, useSaveExercise } from '../use-exercise';

jest.mock('../../data/exercises-repository', () => ({
  exercisesRepository: { get: jest.fn(), create: jest.fn(), update: jest.fn() },
}));

const repo = jest.mocked(exercisesRepository);
let client: QueryClient;

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryTestProvider client={client}>{children}</QueryTestProvider>
);

const EXERCISE: Exercise = {
  id: 'ex-1',
  name: 'Mi remo',
  muscleGroup: null,
  equipment: null,
  instructions: null,
  videoUrl: null,
  source: 'custom',
  isOwn: true,
};

const INPUT: ExerciseInput = {
  name: 'Mi remo',
  muscleGroup: null,
  equipment: null,
  instructions: null,
  videoUrl: null,
};

beforeEach(() => {
  client = createTestQueryClient();
  repo.get.mockReset();
  repo.create.mockReset();
  repo.update.mockReset();
  useSessionStore.setState(LOADING_SESSION);
});

describe('useExercise', () => {
  it('sin sesión no consulta nada', async () => {
    useSessionStore.getState().applySession(null);

    const { result } = await renderHook(() => useExercise('ex-1'), { wrapper });

    expect(result.current.data).toBeUndefined();
    expect(repo.get).not.toHaveBeenCalled();
  });

  it('lee el ejercicio por su id y lo guarda con la clave de la cuenta', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('u-1'));
    repo.get.mockResolvedValue(EXERCISE);

    const { result } = await renderHook(() => useExercise('ex-1'), { wrapper });

    await waitFor(() => {
      expect(result.current.data).toEqual(EXERCISE);
    });
    expect(repo.get).toHaveBeenCalledWith('ex-1');
    expect(client.getQueryData(exerciseKey('u-1', 'ex-1'))).toEqual(EXERCISE);
  });
});

describe('useSaveExercise', () => {
  it('sin id crea un ejercicio propio de la cuenta con sesión', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('u-1'));
    repo.create.mockResolvedValue(EXERCISE);
    const { result } = await renderHook(() => useSaveExercise(), { wrapper });

    await act(async () => {
      await result.current.mutateAsync(INPUT);
    });

    expect(repo.create).toHaveBeenCalledWith('u-1', INPUT);
    expect(repo.update).not.toHaveBeenCalled();
  });

  it('con id guarda los cambios de ese ejercicio', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('u-1'));
    repo.update.mockResolvedValue(EXERCISE);
    const { result } = await renderHook(() => useSaveExercise('ex-1'), { wrapper });

    await act(async () => {
      await result.current.mutateAsync(INPUT);
    });

    expect(repo.update).toHaveBeenCalledWith('ex-1', INPUT);
    expect(repo.create).not.toHaveBeenCalled();
  });

  it('sin sesión falla con un AppError «auth» y no toca la base', async () => {
    useSessionStore.getState().applySession(null);
    const { result } = await renderHook(() => useSaveExercise(), { wrapper });

    await act(async () => {
      await expect(result.current.mutateAsync(INPUT)).rejects.toMatchObject({ code: 'auth' });
    });

    expect(repo.create).not.toHaveBeenCalled();
  });

  it('al guardar invalida todo lo de ejercicios de la cuenta (búsquedas y fichas)', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('u-1'));
    repo.create.mockResolvedValue(EXERCISE);
    const spy = jest.spyOn(client, 'invalidateQueries');
    const { result } = await renderHook(() => useSaveExercise(), { wrapper });

    await act(async () => {
      await result.current.mutateAsync(INPUT);
    });

    expect(spy).toHaveBeenCalledWith({ queryKey: exercisesKey('u-1') });
  });

  it('también invalida cuando el guardado falla', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('u-1'));
    repo.create.mockRejectedValue(new AppError('network'));
    const spy = jest.spyOn(client, 'invalidateQueries');
    const { result } = await renderHook(() => useSaveExercise(), { wrapper });

    await act(async () => {
      await expect(result.current.mutateAsync(INPUT)).rejects.toMatchObject({ code: 'network' });
    });

    expect(spy).toHaveBeenCalledWith({ queryKey: exercisesKey('u-1') });
  });
});
