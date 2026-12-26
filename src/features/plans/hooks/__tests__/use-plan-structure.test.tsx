import type { QueryClient } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { createTestQueryClient, QueryTestProvider } from '@/core/query/test-utils';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';

import { AppError } from '@/core/errors';

import { structureRepository } from '../../data/structure-repository';
import { NO_TARGETS } from '../../domain/diet-targets';
import type { PlanStructure } from '../../domain/plan-structure';
import {
  useAddDay,
  useAddItem,
  useAddMeal,
  useDeleteDay,
  useDeleteMeal,
  useDuplicateDay,
  useDuplicateMeal,
  usePlanStructure,
  useRemoveItem,
  useReorderDays,
  useReorderMeals,
  useUpdateDay,
  useUpdateExercise,
  useUpdateItemQuantity,
  useUpdateMeal,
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
    reorderDays: jest.fn(),
    reorderMeals: jest.fn(),
    duplicateDay: jest.fn(),
    duplicateMeal: jest.fn(),
    deleteDay: jest.fn(),
    deleteMeal: jest.fn(),
    updateDay: jest.fn(),
    updateMeal: jest.fn(),
    updateExercise: jest.fn(),
  },
}));

const repo = jest.mocked(structureRepository);

/** La marca de una fila tal como se leyó (T4.14); con microsegundos, que no se pierden. */
const STAMP = '2026-12-04T10:00:00.123456+00:00';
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
  repo.reorderDays.mockReset().mockResolvedValue(undefined);
  repo.reorderMeals.mockReset().mockResolvedValue(undefined);
  repo.duplicateDay.mockReset().mockResolvedValue(undefined);
  repo.duplicateMeal.mockReset().mockResolvedValue(undefined);
  repo.deleteDay.mockReset().mockResolvedValue(undefined);
  repo.deleteMeal.mockReset().mockResolvedValue(undefined);
  repo.updateDay.mockReset().mockResolvedValue(undefined);
  repo.updateMeal.mockReset().mockResolvedValue(undefined);
  repo.updateExercise.mockReset().mockResolvedValue(undefined);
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
      await result.current.mutateAsync({ itemId: 'i1', quantityG: 80, updatedAt: STAMP });
    });

    expect(repo.updateItemQuantity).toHaveBeenCalledWith('i1', 80, STAMP);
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
        .mutateAsync({ itemId: 'i1', quantityG: 5, updatedAt: STAMP })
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
      await result.current.mutateAsync({ targets: TARGETS, updatedAt: STAMP });
    });

    expect(repo.updateTargets).toHaveBeenCalledWith('p1', TARGETS, STAMP);
    expect(invalidated()).toBe(true);
  });

  it('también invalida si falla, y sin sesión no escribe', async () => {
    repo.updateTargets.mockRejectedValue(new Error('boom'));
    const { result } = await renderHook(() => useUpdateTargets('p1'), { wrapper });
    await act(async () => {
      await result.current
        .mutateAsync({ targets: TARGETS, updatedAt: STAMP })
        .catch(() => undefined);
    });
    expect(invalidated()).toBe(true);

    useSessionStore.getState().applySession(null);
    repo.updateTargets.mockClear();
    const anon = await renderHook(() => useUpdateTargets('p1'), { wrapper });
    await act(async () => {
      await anon.result.current
        .mutateAsync({ targets: TARGETS, updatedAt: STAMP })
        .catch(() => undefined);
    });
    expect(repo.updateTargets).not.toHaveBeenCalled();
  });
});

describe('reordenar, duplicar, borrar y editar días y comidas (T4.11)', () => {
  const invalidated = () => client.getQueryState(planDetailKey('pro-1', 'p1'))?.isInvalidated;

  beforeEach(() => {
    useSessionStore.getState().applySession(fakeAuthSession('pro-1'));
    client.setQueryData(planDetailKey('pro-1', 'p1'), structure('p1'));
  });

  it('reordenar los días manda al plan dado la lista completa, e invalida su estructura', async () => {
    const { result } = await renderHook(() => useReorderDays('p1'), { wrapper });

    await act(async () => {
      await result.current.mutateAsync({ dayIds: ['d2', 'd1'] });
    });

    expect(repo.reorderDays).toHaveBeenCalledWith('p1', ['d2', 'd1']);
    expect(invalidated()).toBe(true);
  });

  it('reordenar las comidas las manda al día dado, sin el id del día dentro de la lista', async () => {
    const { result } = await renderHook(() => useReorderMeals('p1'), { wrapper });

    await act(async () => {
      await result.current.mutateAsync({ dayId: 'd1', mealIds: ['m2', 'm1'] });
    });

    expect(repo.reorderMeals).toHaveBeenCalledWith('d1', ['m2', 'm1']);
    expect(invalidated()).toBe(true);
  });

  it('duplicar un día y una comida manda su id e invalida la estructura', async () => {
    const { result } = await renderHook(
      () => ({ day: useDuplicateDay('p1'), meal: useDuplicateMeal('p1') }),
      { wrapper },
    );

    await act(async () => {
      await result.current.day.mutateAsync({ dayId: 'd1' });
    });
    expect(repo.duplicateDay).toHaveBeenCalledWith('d1');
    expect(invalidated()).toBe(true);

    await client.resetQueries({ queryKey: planDetailKey('pro-1', 'p1') });
    client.setQueryData(planDetailKey('pro-1', 'p1'), structure('p1'));
    await act(async () => {
      await result.current.meal.mutateAsync({ mealId: 'm1' });
    });
    expect(repo.duplicateMeal).toHaveBeenCalledWith('m1');
    expect(invalidated()).toBe(true);
  });

  it('borrar un día y una comida manda su id', async () => {
    const { result } = await renderHook(
      () => ({ day: useDeleteDay('p1'), meal: useDeleteMeal('p1') }),
      { wrapper },
    );

    await act(async () => {
      await result.current.day.mutateAsync({ dayId: 'd1' });
      await result.current.meal.mutateAsync({ mealId: 'm1' });
    });

    expect(repo.deleteDay).toHaveBeenCalledWith('d1');
    expect(repo.deleteMeal).toHaveBeenCalledWith('m1');
    expect(invalidated()).toBe(true);
  });

  it('renombrar un día y editar una comida mandan el id aparte de los datos', async () => {
    const { result } = await renderHook(
      () => ({ day: useUpdateDay('p1'), meal: useUpdateMeal('p1') }),
      { wrapper },
    );

    await act(async () => {
      await result.current.day.mutateAsync({
        dayId: 'd1',
        name: 'Lunes',
        weekdays: [1],
        updatedAt: STAMP,
      });
      await result.current.meal.mutateAsync({
        mealId: 'm1',
        mealType: 'dinner',
        label: null,
        updatedAt: STAMP,
      });
    });

    expect(repo.updateDay).toHaveBeenCalledWith('d1', { name: 'Lunes', weekdays: [1] }, STAMP);
    expect(repo.updateMeal).toHaveBeenCalledWith('m1', { mealType: 'dinner', label: null }, STAMP);
    expect(invalidated()).toBe(true);
  });

  it('también invalidan si fallan (la lista pudo quedar vieja: hay que volver a leer)', async () => {
    repo.reorderDays.mockRejectedValue(new Error('conflict'));
    const { result } = await renderHook(() => useReorderDays('p1'), { wrapper });

    await act(async () => {
      await result.current.mutateAsync({ dayIds: ['d1'] }).catch(() => undefined);
    });

    expect(invalidated()).toBe(true);
  });

  it('sin sesión no escriben nada', async () => {
    useSessionStore.getState().applySession(null);
    const { result } = await renderHook(
      () => ({
        reorderDays: useReorderDays('p1'),
        reorderMeals: useReorderMeals('p1'),
        duplicateDay: useDuplicateDay('p1'),
        duplicateMeal: useDuplicateMeal('p1'),
        deleteDay: useDeleteDay('p1'),
        deleteMeal: useDeleteMeal('p1'),
        updateDay: useUpdateDay('p1'),
        updateMeal: useUpdateMeal('p1'),
      }),
      { wrapper },
    );

    await act(async () => {
      const all = result.current;
      await all.reorderDays.mutateAsync({ dayIds: ['d1'] }).catch(() => undefined);
      await all.reorderMeals.mutateAsync({ dayId: 'd1', mealIds: ['m1'] }).catch(() => undefined);
      await all.duplicateDay.mutateAsync({ dayId: 'd1' }).catch(() => undefined);
      await all.duplicateMeal.mutateAsync({ mealId: 'm1' }).catch(() => undefined);
      await all.deleteDay.mutateAsync({ dayId: 'd1' }).catch(() => undefined);
      await all.deleteMeal.mutateAsync({ mealId: 'm1' }).catch(() => undefined);
      await all.updateDay
        .mutateAsync({ dayId: 'd1', name: null, weekdays: [], updatedAt: STAMP })
        .catch(() => undefined);
      await all.updateMeal
        .mutateAsync({ mealId: 'm1', mealType: 'lunch', label: null, updatedAt: STAMP })
        .catch(() => undefined);
    });

    expect(repo.reorderDays).not.toHaveBeenCalled();
    expect(repo.reorderMeals).not.toHaveBeenCalled();
    expect(repo.duplicateDay).not.toHaveBeenCalled();
    expect(repo.duplicateMeal).not.toHaveBeenCalled();
    expect(repo.deleteDay).not.toHaveBeenCalled();
    expect(repo.deleteMeal).not.toHaveBeenCalled();
    expect(repo.updateDay).not.toHaveBeenCalled();
    expect(repo.updateMeal).not.toHaveBeenCalled();
  });
});

describe('las ediciones llevan la marca de la fila y esperan a la nueva lectura (T4.14, ADR 0041)', () => {
  const DETAILS = {
    sets: 3,
    repsMin: 8,
    repsMax: 12,
    restSeconds: null,
    targetRpe: null,
    notes: null,
  };

  beforeEach(() => {
    useSessionStore.getState().applySession(fakeAuthSession('pro-1'));
    client.setQueryData(planDetailKey('pro-1', 'p1'), structure('p1'));
  });

  it('editar un ejercicio manda el id, los detalles y la marca, cada cosa en su sitio', async () => {
    const { result } = await renderHook(() => useUpdateExercise('p1'), { wrapper });

    await act(async () => {
      await result.current.mutateAsync({ exerciseRowId: 'e1', ...DETAILS, updatedAt: STAMP });
    });

    expect(repo.updateExercise).toHaveBeenCalledWith('e1', DETAILS, STAMP);
    expect(client.getQueryState(planDetailKey('pro-1', 'p1'))?.isInvalidated).toBe(true);
  });

  it('sin sesión no edita el ejercicio', async () => {
    useSessionStore.getState().applySession(null);
    const { result } = await renderHook(() => useUpdateExercise('p1'), { wrapper });

    await act(async () => {
      await result.current
        .mutateAsync({ exerciseRowId: 'e1', ...DETAILS, updatedAt: STAMP })
        .catch(() => undefined);
    });

    expect(repo.updateExercise).not.toHaveBeenCalled();
  });

  it('un conflicto llega tal cual a quien llamó (la pantalla lo reconoce), y también se vuelve a leer', async () => {
    repo.updateDay.mockRejectedValue(new AppError('conflict'));
    const { result } = await renderHook(() => useUpdateDay('p1'), { wrapper });

    let failure: unknown;
    await act(async () => {
      failure = await result.current
        .mutateAsync({ dayId: 'd1', name: 'x', weekdays: [], updatedAt: STAMP })
        .catch((error: unknown) => error);
    });

    expect(failure).toBeInstanceOf(AppError);
    expect(failure).toMatchObject({ code: 'conflict' });
    expect(client.getQueryState(planDetailKey('pro-1', 'p1'))?.isInvalidated).toBe(true);
  });

  it('la escritura sigue en curso hasta que termina la nueva lectura: no se puede reeditar con la marca vieja', async () => {
    let release: (value: PlanStructure) => void = () => undefined;
    repo.read.mockResolvedValueOnce(structure('p1')).mockImplementationOnce(
      () =>
        new Promise<PlanStructure>((resolve) => {
          release = resolve;
        }),
    );
    const { result } = await renderHook(
      () => ({ plan: usePlanStructure('p1'), update: useUpdateItemQuantity('p1') }),
      { wrapper },
    );
    await waitFor(() => {
      expect(result.current.plan.isSuccess).toBe(true);
    });

    let finished = false;
    await act(async () => {
      void result.current.update
        .mutateAsync({ itemId: 'i1', quantityG: 80, updatedAt: STAMP })
        .then(() => {
          finished = true;
        });
    });

    // La escritura ya terminó, pero la lectura que la sigue no: sigue pendiente.
    // TanStack Query avisa a React en un `setTimeout(0)`: se espera a ver el estado en lugar de leerlo justo tras la llamada.
    await waitFor(() => {
      expect(repo.read).toHaveBeenCalledTimes(2);
      expect(result.current.update.isPending).toBe(true);
    });
    expect(repo.updateItemQuantity).toHaveBeenCalledTimes(1);
    expect(finished).toBe(false);

    await act(async () => {
      release(structure('p1'));
    });

    await waitFor(() => {
      expect(result.current.update.isPending).toBe(false);
    });
    expect(finished).toBe(true);
  });
});
