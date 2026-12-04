import type { QueryClient } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { createTestQueryClient, QueryTestProvider } from '@/core/query/test-utils';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';

import { structureRepository } from '../../data/structure-repository';
import type { PlanStructure } from '../../domain/plan-structure';
import { useAddDay, useAddMeal, usePlanStructure } from '../use-plan-structure';
import { plansKey, planDetailKey } from '../use-plans';

jest.mock('../../data/structure-repository', () => ({
  structureRepository: { read: jest.fn(), addDay: jest.fn(), addMeal: jest.fn() },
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
  days: [],
});

beforeEach(() => {
  client = createTestQueryClient();
  repo.read.mockReset();
  repo.addDay.mockReset().mockResolvedValue(undefined);
  repo.addMeal.mockReset().mockResolvedValue(undefined);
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
