import type { QueryClient } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { createTestQueryClient, QueryTestProvider } from '@/core/query/test-utils';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';

import { foodsRepository } from '../../data/foods-repository';
import type { Food } from '../../domain/food';
import { foodSearchKey, useFoodSearch } from '../use-food-search';

jest.mock('../../data/foods-repository', () => ({
  foodsRepository: { search: jest.fn() },
}));

const repo = jest.mocked(foodsRepository);
let client: QueryClient;

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryTestProvider client={client}>{children}</QueryTestProvider>
);

function food(id: string, name: string): Food {
  return {
    id,
    name,
    brand: null,
    kcal: 10,
    proteinG: 1,
    carbsG: 1,
    fatG: 1,
    fiberG: null,
    source: 'bedca',
    isOwn: false,
  };
}

function setUp(text: string) {
  return renderHook((props: { text: string }) => useFoodSearch(props.text), {
    wrapper,
    initialProps: { text },
  });
}

beforeEach(() => {
  client = createTestQueryClient();
  repo.search.mockReset();
  useSessionStore.setState(LOADING_SESSION);
});

describe('foodSearchKey', () => {
  it('lleva la cuenta antes que el texto y normaliza el texto', () => {
    expect(foodSearchKey('u-1', '  pollo   pechuga ')).toEqual([
      'library',
      'u-1',
      'foods',
      'search',
      'pollo pechuga',
    ]);
    expect(foodSearchKey('u-1', 'pollo ')).toEqual(foodSearchKey('u-1', 'pollo'));
    expect(foodSearchKey('u-1', 'pollo')).not.toEqual(foodSearchKey('u-2', 'pollo'));
  });
});

describe('useFoodSearch', () => {
  it('sin sesión no busca nada', async () => {
    useSessionStore.getState().applySession(null);

    const { result } = await setUp('pollo');

    expect(result.current.data).toBeUndefined();
    expect(repo.search).not.toHaveBeenCalled();
  });

  it('busca con el texto normalizado', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('u-1'));
    repo.search.mockResolvedValue([food('1', 'Pollo')]);

    const { result } = await setUp('  pollo  ');

    await waitFor(() => {
      expect(result.current.data).toEqual([food('1', 'Pollo')]);
    });
    expect(repo.search).toHaveBeenCalledWith('pollo');
  });

  it('con un texto nuevo sigue enseñando la lista anterior (de la misma cuenta) hasta que llega la nueva', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('u-1'));
    repo.search.mockImplementation((query: string) =>
      query === 'a' ? Promise.resolve([food('1', 'Anís')]) : new Promise(() => undefined),
    );
    const { result, rerender } = await setUp('a');
    await waitFor(() => {
      expect(result.current.data).toHaveLength(1);
    });

    await rerender({ text: 'b' });

    expect(result.current.isPlaceholderData).toBe(true);
    expect(result.current.data).toEqual([food('1', 'Anís')]);
  });

  it('al cambiar de cuenta NO enseña la lista de la anterior, ni un instante', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('u-1'));
    // Solo la cuenta u-1 recibe respuesta: la búsqueda de u-2 se queda esperando.
    repo.search
      .mockResolvedValueOnce([food('1', 'Anís')])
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
