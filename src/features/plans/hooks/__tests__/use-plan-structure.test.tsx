import type { QueryClient } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { createTestQueryClient, QueryTestProvider } from '@/core/query/test-utils';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';

import { structureRepository } from '../../data/structure-repository';
import { NO_TARGETS } from '../../domain/diet-targets';
import type { PlanStructure } from '../../domain/plan-structure';
import {
  useAddDay,
  useAddItem,
  useAddMeal,
  usePlanStructure,
  useRemoveItem,
  useUpdateItemQuantity,
  useUpdateTargets,
} from '../use-plan-structure';
import { plansKey, planDetailKey } from '../use-plans';

jest.mock('../../data/structure-repository', () => ({
  structureRepository: {
    read: jest.fn(),
    addDay: jest.fn(),
    addMeal: jest.fn(),
    addItem: jest.fn(),
    updateItemQuantity: jest.fn(),
    removeItem: jest.fn(),
    updateTargets: jest.fn(),
  },
}));

const repo = jest.mocked(structureRepository);
let client: QueryClient;

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryTestProvider client={client}>{children}</QueryTestProvider>
);

const structure = (id: string): PlanStructure => ({
  plan: {
    id,
    kind: 'diet',
    name: id,
    status: 'draft',
    clientId: null,
    updatedAt: '2026-12-04T10:00:00Z',
  },
  targets: NO_TARGETS,
  days: [],
});

beforeEach(() => {
  client = createTestQueryClient();
  repo.read.mockReset();
  repo.addDay.mockReset().mockResolvedValue(undefined);
  repo.addMeal.mockReset().mockResolvedValue(undefined);
  repo.addItem.mockReset().mockResolvedValue(undefined);
  repo.updateItemQuantity.mockReset().mockResolvedValue(undefined);
  repo.removeItem.mockReset().mockResolvedValue(undefined);
  repo.updateTargets.mockReset().mockResolvedValue(undefined);
  useSessionStore.setState(LOADING_SESSION);
});

describe('planDetailKey', () => {
  it('lleva la cuenta y el plan, y cuelga de la familia que invalida plansKey', () => {
    expect(planDetailKey('pro-1', 'p1')).toEqual(['plans', 'pro-1', 'detail', 'p1']);
    expect(planDetailKey('pro-1', 'p1')).not.toEqual(planDetailKey('pro-1', 'p2'));
    expect(planDetailKey('pro-1', 'p1')).not.toEqual(planDetailKey('pro-2', 'p1'));
    expect(planDetailKey('pro-1', 'p1').slice(0, 2)).toEqual(plansKey('pro-1'));
  });
});

describe('usePlanStructure', () => {
  it('sin sesión no consulta nada', async () => {
    useSessionStore.getState().applySession(null);

    const { result } = await renderHook(() => usePlanStructure('p1'), { wrapper });

    expect(result.current.data).toBeUndefined();
    expect(repo.read).not.toHaveBeenCalled();
  });

  it('lee cada plan por su id y no mezcla dos planes', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('pro-1'));
    repo.read.mockImplementation((id: string) => Promise.resolve(structure(id)));
    const { result, rerender } = await renderHook(
      (props: { id: string }) => usePlanStructure(props.id),
      {
        wrapper,
        initialProps: { id: 'p1' },
      },
    );
    await waitFor(() => {
      expect(result.current.data?.plan.id).toBe('p1');
    });

    await rerender({ id: 'p2' });

    await waitFor(() => {
      expect(result.current.data?.plan.id).toBe('p2');
    });
    expect(client.getQueryData(planDetailKey('pro-1', 'p1'))).toMatchObject({ plan: { id: 'p1' } });
  });
});

describe('useAddDay / useAddMeal', () => {
  beforeEach(() => {
    useSessionStore.getState().applySession(fakeAuthSession('pro-1'));
  });

  it('añadir un día escribe en el plan dado e invalida su estructura', async () => {
    client.setQueryData(planDetailKey('pro-1', 'p1'), structure('p1'));
    const { result } = await renderHook(() => useAddDay('p1'), { wrapper });

    await act(async () => {
      await result.current.mutateAsync({ name: 'Lunes' });
    });

    expect(repo.addDay).toHaveBeenCalledWith('p1', { name: 'Lunes' });
    expect(client.getQueryState(planDetailKey('pro-1', 'p1'))?.isInvalidated).toBe(true);
  });

  it('añadir una comida la manda al día dado, sin el id del día dentro de los datos', async () => {
    client.setQueryData(planDetailKey('pro-1', 'p1'), structure('p1'));
    const { result } = await renderHook(() => useAddMeal('p1'), { wrapper });

    await act(async () => {
      await result.current.mutateAsync({ dayId: 'd1', mealType: 'lunch', label: null });
    });

    expect(repo.addMeal).toHaveBeenCalledWith('d1', { mealType: 'lunch', label: null });
    expect(client.getQueryState(planDetailKey('pro-1', 'p1'))?.isInvalidated).toBe(true);
  });

  it('también invalida si falla, y sin sesión no escribe', async () => {
    repo.addDay.mockRejectedValue(new Error('boom'));
    client.setQueryData(planDetailKey('pro-1', 'p1'), structure('p1'));
    const { result } = await renderHook(() => useAddDay('p1'), { wrapper });
    await act(async () => {
      await result.current.mutateAsync({ name: null }).catch(() => undefined);
    });
    expect(client.getQueryState(planDetailKey('pro-1', 'p1'))?.isInvalidated).toBe(true);

    useSessionStore.getState().applySession(null);
    repo.addDay.mockClear();
    const anon = await renderHook(() => useAddDay('p1'), { wrapper });
    await act(async () => {
      await anon.result.current.mutateAsync({ name: null }).catch(() => undefined);
    });
    expect(repo.addDay).not.toHaveBeenCalled();
  });
});

describe('useAddItem / useUpdateItemQuantity / useRemoveItem (T4.9)', () => {
  beforeEach(() => {
    useSessionStore.getState().applySession(fakeAuthSession('pro-1'));
    client.setQueryData(planDetailKey('pro-1', 'p1'), structure('p1'));
  });

  const invalidated = () => client.getQueryState(planDetailKey('pro-1', 'p1'))?.isInvalidated;

  it('añadir un alimento lo manda a la comida dada, sin el id de la comida dentro de los datos', async () => {
    const { result } = await renderHook(() => useAddItem('p1'), { wrapper });

    await act(async () => {
      await result.current.mutateAsync({ mealId: 'm1', foodId: 'f1', quantityG: 150 });
    });

    expect(repo.addItem).toHaveBeenCalledWith('m1', { foodId: 'f1', quantityG: 150 });
    expect(invalidated()).toBe(true);
  });

  it('cambiar la cantidad escribe en el alimento dado e invalida la estructura', async () => {
    const { result } = await renderHook(() => useUpdateItemQuantity('p1'), { wrapper });

    await act(async () => {
      await result.current.mutateAsync({ itemId: 'i1', quantityG: 80 });
    });

    expect(repo.updateItemQuantity).toHaveBeenCalledWith('i1', 80);
    expect(invalidated()).toBe(true);
  });

  it('quitar un alimento borra el dado e invalida la estructura', async () => {
    const { result } = await renderHook(() => useRemoveItem('p1'), { wrapper });

    await act(async () => {
      await result.current.mutateAsync({ itemId: 'i1' });
    });

    expect(repo.removeItem).toHaveBeenCalledWith('i1');
    expect(invalidated()).toBe(true);
  });

  it('también invalidan si fallan, y sin sesión no escriben', async () => {
    repo.addItem.mockRejectedValue(new Error('boom'));
    const { result } = await renderHook(() => useAddItem('p1'), { wrapper });
    await act(async () => {
      await result.current
        .mutateAsync({ mealId: 'm1', foodId: 'f1', quantityG: 1 })
        .catch(() => undefined);
    });
    expect(invalidated()).toBe(true);

    useSessionStore.getState().applySession(null);
    const anon = await renderHook(
      () => ({ update: useUpdateItemQuantity('p1'), remove: useRemoveItem('p1') }),
      { wrapper },
    );
    await act(async () => {
      await anon.result.current.update
        .mutateAsync({ itemId: 'i1', quantityG: 5 })
        .catch(() => undefined);
      await anon.result.current.remove.mutateAsync({ itemId: 'i1' }).catch(() => undefined);
    });
    expect(repo.updateItemQuantity).not.toHaveBeenCalled();
    expect(repo.removeItem).not.toHaveBeenCalled();
  });
});

describe('useUpdateTargets (T4.10)', () => {
  const TARGETS = { kcal: 2000, proteinG: 150, carbsG: null, fatG: 60.5 };
  const invalidated = () => client.getQueryState(planDetailKey('pro-1', 'p1'))?.isInvalidated;

  beforeEach(() => {
    useSessionStore.getState().applySession(fakeAuthSession('pro-1'));
    client.setQueryData(planDetailKey('pro-1', 'p1'), structure('p1'));
  });

  it('fija los objetivos del plan dado e invalida su estructura', async () => {
    const { result } = await renderHook(() => useUpdateTargets('p1'), { wrapper });

    await act(async () => {
      await result.current.mutateAsync(TARGETS);
    });

    expect(repo.updateTargets).toHaveBeenCalledWith('p1', TARGETS);
    expect(invalidated()).toBe(true);
  });

  it('también invalida si falla, y sin sesión no escribe', async () => {
    repo.updateTargets.mockRejectedValue(new Error('boom'));
    const { result } = await renderHook(() => useUpdateTargets('p1'), { wrapper });
    await act(async () => {
      await result.current.mutateAsync(TARGETS).catch(() => undefined);
    });
    expect(invalidated()).toBe(true);

    useSessionStore.getState().applySession(null);
    repo.updateTargets.mockClear();
    const anon = await renderHook(() => useUpdateTargets('p1'), { wrapper });
    await act(async () => {
      await anon.result.current.mutateAsync(TARGETS).catch(() => undefined);
    });
    expect(repo.updateTargets).not.toHaveBeenCalled();
  });
});
