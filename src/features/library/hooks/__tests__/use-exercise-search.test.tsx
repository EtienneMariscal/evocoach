import type { QueryClient } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { createTestQueryClient, QueryTestProvider } from '@/core/query/test-utils';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';

import { exercisesRepository } from '../../data/exercises-repository';
import type { Exercise } from '../../domain/exercise';
import { exerciseSearchKey, useExerciseSearch } from '../use-exercise-search';

jest.mock('../../data/exercises-repository', () => ({
  exercisesRepository: { search: jest.fn() },
}));

const repo = jest.mocked(exercisesRepository);
let client: QueryClient;

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryTestProvider client={client}>{children}</QueryTestProvider>
);

function exercise(id: string, name: string): Exercise {
  return {
    id,
    name,
    muscleGroup: 'Pecho',
    equipment: null,
    instructions: null,
    videoUrl: null,
    source: 'seed',
    isOwn: false,
  };
}

function setUp(text: string) {
  return renderHook((props: { text: string }) => useExerciseSearch(props.text), {
    wrapper,
    initialProps: { text },
  });
}

beforeEach(() => {
  client = createTestQueryClient();
  repo.search.mockReset();
  useSessionStore.setState(LOADING_SESSION);
});

describe('exerciseSearchKey', () => {
  it('lleva la cuenta antes que el texto y normaliza el texto', () => {
    expect(exerciseSearchKey('u-1', '  press   banca ')).toEqual([
      'library',
      'u-1',
      'exercises',
      'search',
      'press banca',
    ]);
    expect(exerciseSearchKey('u-1', 'press ')).toEqual(exerciseSearchKey('u-1', 'press'));
    expect(exerciseSearchKey('u-1', 'press')).not.toEqual(exerciseSearchKey('u-2', 'press'));
  });
});

describe('useExerciseSearch', () => {
  it('sin sesión no busca nada', async () => {
    useSessionStore.getState().applySession(null);

    const { result } = await setUp('press');

    expect(result.current.data).toBeUndefined();
    expect(repo.search).not.toHaveBeenCalled();
  });

  it('busca con el texto normalizado', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('u-1'));
    repo.search.mockResolvedValue([exercise('1', 'Press banca')]);

    const { result } = await setUp('  press  ');

    await waitFor(() => {
      expect(result.current.data).toEqual([exercise('1', 'Press banca')]);
    });
    expect(repo.search).toHaveBeenCalledWith('press');
  });

  it('con un texto nuevo sigue enseñando la lista anterior (de la misma cuenta) hasta que llega la nueva', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('u-1'));
    repo.search.mockImplementation((query: string) =>
      query === 'a' ? Promise.resolve([exercise('1', 'Aperturas')]) : new Promise(() => undefined),
    );
    const { result, rerender } = await setUp('a');
    await waitFor(() => {
      expect(result.current.data).toHaveLength(1);
    });

    await rerender({ text: 'b' });

    expect(result.current.isPlaceholderData).toBe(true);
    expect(result.current.data).toEqual([exercise('1', 'Aperturas')]);
  });

  it('al cambiar de cuenta NO enseña la lista de la anterior, ni un instante', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('u-1'));
    // Solo la cuenta u-1 recibe respuesta: la búsqueda de u-2 se queda esperando.
    repo.search
      .mockResolvedValueOnce([exercise('1', 'Aperturas')])
      .mockReturnValue(new Promise(() => undefined));
    const { result } = await setUp('a');
    await waitFor(() => {
      expect(result.current.data).toHaveLength(1);
    });

    await act(async () => {
      useSessionStore.getState().applySession(fakeAuthSession('u-2'));
    });

    expect(repo.search).toHaveBeenCalledTimes(2);
    expect(result.current.data).toBeUndefined();
    expect(result.current.isPlaceholderData).toBe(false);
  });
});
