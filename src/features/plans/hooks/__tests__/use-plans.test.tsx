import type { QueryClient } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { createTestQueryClient, QueryTestProvider } from '@/core/query/test-utils';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';

import { plansRepository } from '../../data/plans-repository';
import type { PlanSummary } from '../../domain/plan';
import {
  planDetailKey,
  plansKey,
  plansListKey,
  useArchivePlan,
  useAssignTemplate,
  useCreatePlan,
  usePlans,
  usePublishPlan,
  useSaveAsTemplate,
} from '../use-plans';

jest.mock('../../data/plans-repository', () => ({
  plansRepository: {
    list: jest.fn(),
    create: jest.fn(),
    saveAsTemplate: jest.fn(),
    assignTemplate: jest.fn(),
    publish: jest.fn(),
    archive: jest.fn(),
  },
}));

const repo = jest.mocked(plansRepository);
let client: QueryClient;

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryTestProvider client={client}>{children}</QueryTestProvider>
);

const plan = (id: string, clientId: string | null): PlanSummary => ({
  id,
  kind: 'diet',
  name: id,
  status: 'draft',
  clientId,
  updatedAt: '2026-12-04T10:00:00Z',
});

beforeEach(() => {
  client = createTestQueryClient();
  repo.list.mockReset();
  repo.create.mockReset();
  repo.saveAsTemplate.mockReset();
  repo.assignTemplate.mockReset();
  repo.publish.mockReset();
  repo.archive.mockReset();
  useSessionStore.setState(LOADING_SESSION);
});

describe('plansListKey', () => {
  it('lleva la cuenta y distingue cada cliente de las plantillas', () => {
    expect(plansListKey('pro-1', 'cli-1')).toEqual(['plans', 'pro-1', 'list', 'cli-1']);
    expect(plansListKey('pro-1', null)).toEqual(['plans', 'pro-1', 'list', 'templates']);
    expect(plansListKey('pro-1', 'cli-1')).not.toEqual(plansListKey('pro-1', 'cli-2'));
    expect(plansListKey('pro-1', 'cli-1')).not.toEqual(plansListKey('pro-2', 'cli-1'));
  });

  it('todas cuelgan de la familia de la cuenta, para que una invalidación las alcance', () => {
    expect(plansListKey('pro-1', 'cli-1').slice(0, 2)).toEqual(plansKey('pro-1'));
    expect(plansListKey('pro-1', null).slice(0, 2)).toEqual(plansKey('pro-1'));
  });
});

describe('usePlans', () => {
  it('sin sesión no consulta nada', async () => {
    useSessionStore.getState().applySession(null);

    const { result } = await renderHook(() => usePlans('cli-1'), { wrapper });

    expect(result.current.data).toBeUndefined();
    expect(repo.list).not.toHaveBeenCalled();
  });

  it('pide los planes del cliente, y las plantillas con null, sin mezclarlos', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('pro-1'));
    repo.list.mockImplementation((clientId: string | null) =>
      Promise.resolve([plan(clientId === null ? 'plantilla' : 'del-cliente', clientId)]),
    );

    const mine = await renderHook(() => usePlans('cli-1'), { wrapper });
    const templates = await renderHook(() => usePlans(null), { wrapper });

    await waitFor(() => {
      expect(mine.result.current.data?.[0]?.id).toBe('del-cliente');
      expect(templates.result.current.data?.[0]?.id).toBe('plantilla');
    });
    expect(repo.list).toHaveBeenCalledWith('cli-1');
    expect(repo.list).toHaveBeenCalledWith(null);
  });
});

describe('useCreatePlan', () => {
  it('crea con el dueño de la sesión y el cliente dado, e invalida todas las listas de la cuenta', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('pro-1'));
    repo.create.mockResolvedValue(plan('nuevo', 'cli-1'));
    client.setQueryData(plansListKey('pro-1', 'cli-1'), []);
    client.setQueryData(plansListKey('pro-1', null), []);
    const { result } = await renderHook(() => useCreatePlan('cli-1'), { wrapper });

    await act(async () => {
      await result.current.mutateAsync({ kind: 'diet', name: 'Definición' });
    });

    expect(repo.create).toHaveBeenCalledWith('pro-1', 'cli-1', {
      kind: 'diet',
      name: 'Definición',
    });
    expect(client.getQueryState(plansListKey('pro-1', 'cli-1'))?.isInvalidated).toBe(true);
    expect(client.getQueryState(plansListKey('pro-1', null))?.isInvalidated).toBe(true);
  });

  it('también invalida si falla (el servidor pudo guardarlo antes de caer la respuesta)', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('pro-1'));
    repo.create.mockRejectedValue(new Error('boom'));
    client.setQueryData(plansListKey('pro-1', null), []);
    const { result } = await renderHook(() => useCreatePlan(null), { wrapper });

    await act(async () => {
      await result.current.mutateAsync({ kind: 'routine', name: 'Fuerza' }).catch(() => undefined);
    });

    expect(client.getQueryState(plansListKey('pro-1', null))?.isInvalidated).toBe(true);
  });

  it('sin sesión rechaza sin llamar al repositorio', async () => {
    useSessionStore.getState().applySession(null);
    const { result } = await renderHook(() => useCreatePlan('cli-1'), { wrapper });

    await act(async () => {
      await result.current.mutateAsync({ kind: 'diet', name: 'X' }).catch(() => undefined);
    });

    expect(repo.create).not.toHaveBeenCalled();
  });
});

describe('useSaveAsTemplate (T4.15)', () => {
  it('guarda el plan dado con el nombre, devuelve el id e invalida solo la lista de plantillas', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('pro-1'));
    repo.saveAsTemplate.mockResolvedValue('tpl-1');
    client.setQueryData(plansListKey('pro-1', 'cli-1'), []);
    client.setQueryData(plansListKey('pro-1', null), []);
    const { result } = await renderHook(() => useSaveAsTemplate('plan-1'), { wrapper });

    let id: string | undefined;
    await act(async () => {
      id = await result.current.mutateAsync('Definición base');
    });

    expect(repo.saveAsTemplate).toHaveBeenCalledWith('plan-1', 'Definición base');
    expect(id).toBe('tpl-1');
    expect(client.getQueryState(plansListKey('pro-1', null))?.isInvalidated).toBe(true);
    expect(client.getQueryState(plansListKey('pro-1', 'cli-1'))?.isInvalidated).toBe(false);
  });

  it('también invalida si falla (el servidor pudo guardarla antes de caer la respuesta)', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('pro-1'));
    repo.saveAsTemplate.mockRejectedValue(new Error('boom'));
    client.setQueryData(plansListKey('pro-1', null), []);
    const { result } = await renderHook(() => useSaveAsTemplate('plan-1'), { wrapper });

    await act(async () => {
      await result.current.mutateAsync('X').catch(() => undefined);
    });

    expect(client.getQueryState(plansListKey('pro-1', null))?.isInvalidated).toBe(true);
  });

  it('la mutación no espera a que se refresque la lista (la pantalla abre la plantilla ya)', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('pro-1'));
    repo.saveAsTemplate.mockResolvedValue('tpl-1');
    let release: (value: readonly PlanSummary[]) => void = () => undefined;
    repo.list.mockImplementation(
      () =>
        new Promise<readonly PlanSummary[]>((resolve) => {
          release = resolve;
        }),
    );
    const { result } = await renderHook(
      () => ({ templates: usePlans(null), save: useSaveAsTemplate('plan-1') }),
      { wrapper },
    );
    await waitFor(() => {
      expect(repo.list).toHaveBeenCalledTimes(1);
    });
    await act(async () => {
      release([]);
    });
    await waitFor(() => {
      expect(result.current.templates.isSuccess).toBe(true);
    });
    let refetchStarted = false;
    repo.list.mockImplementation(
      () =>
        new Promise<readonly PlanSummary[]>(() => {
          refetchStarted = true;
        }),
    );

    await act(async () => {
      await result.current.save.mutateAsync('X');
    });

    // TanStack Query avisa a React en un `setTimeout(0)`: se espera a ver el estado en lugar de leerlo justo tras la llamada.
    await waitFor(() => {
      expect(result.current.save.isSuccess).toBe(true);
    });
    expect(refetchStarted).toBe(true);
  });

  it('sin sesión rechaza sin llamar al repositorio', async () => {
    useSessionStore.getState().applySession(null);
    const { result } = await renderHook(() => useSaveAsTemplate('plan-1'), { wrapper });

    await act(async () => {
      await result.current.mutateAsync('X').catch(() => undefined);
    });

    expect(repo.saveAsTemplate).not.toHaveBeenCalled();
  });
});

describe('useAssignTemplate (T4.16)', () => {
  it('asigna la plantilla dada al cliente y el día, devuelve el id e invalida solo la lista de ESE cliente', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('pro-1'));
    repo.assignTemplate.mockResolvedValue('plan-9');
    client.setQueryData(plansListKey('pro-1', 'cli-1'), []);
    client.setQueryData(plansListKey('pro-1', 'cli-2'), []);
    client.setQueryData(plansListKey('pro-1', null), []);
    const { result } = await renderHook(() => useAssignTemplate('tpl-1'), { wrapper });

    let id: string | undefined;
    await act(async () => {
      id = await result.current.mutateAsync({ clientId: 'cli-1', startsOn: '2026-12-15' });
    });

    expect(repo.assignTemplate).toHaveBeenCalledWith('tpl-1', 'cli-1', '2026-12-15');
    expect(id).toBe('plan-9');
    expect(client.getQueryState(plansListKey('pro-1', 'cli-1'))?.isInvalidated).toBe(true);
    expect(client.getQueryState(plansListKey('pro-1', 'cli-2'))?.isInvalidated).toBe(false);
    expect(client.getQueryState(plansListKey('pro-1', null))?.isInvalidated).toBe(false);
  });

  it('la mutación no espera a que se refresque la lista (la pantalla abre el plan nuevo ya)', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('pro-1'));
    repo.assignTemplate.mockResolvedValue('plan-9');
    let release: (value: readonly PlanSummary[]) => void = () => undefined;
    repo.list.mockImplementation(
      () =>
        new Promise<readonly PlanSummary[]>((resolve) => {
          release = resolve;
        }),
    );
    const { result } = await renderHook(
      () => ({ list: usePlans('cli-1'), assign: useAssignTemplate('tpl-1') }),
      { wrapper },
    );
    await waitFor(() => {
      expect(repo.list).toHaveBeenCalledTimes(1);
    });
    await act(async () => {
      release([]);
    });
    await waitFor(() => {
      expect(result.current.list.isSuccess).toBe(true);
    });
    let refetchStarted = false;
    repo.list.mockImplementation(
      () =>
        new Promise<readonly PlanSummary[]>(() => {
          refetchStarted = true;
        }),
    );

    await act(async () => {
      await result.current.assign.mutateAsync({ clientId: 'cli-1', startsOn: null });
    });

    // TanStack Query avisa a React en un `setTimeout(0)`: se espera a ver el estado en lugar de leerlo justo tras la llamada.
    await waitFor(() => {
      expect(result.current.assign.isSuccess).toBe(true);
    });
    expect(refetchStarted).toBe(true);
  });

  it('sin fecha manda null', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('pro-1'));
    repo.assignTemplate.mockResolvedValue('plan-9');
    const { result } = await renderHook(() => useAssignTemplate('tpl-1'), { wrapper });

    await act(async () => {
      await result.current.mutateAsync({ clientId: 'cli-1', startsOn: null });
    });

    expect(repo.assignTemplate).toHaveBeenCalledWith('tpl-1', 'cli-1', null);
  });

  it('también invalida si falla (el servidor pudo guardarlo antes de caer la respuesta)', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('pro-1'));
    repo.assignTemplate.mockRejectedValue(new Error('boom'));
    client.setQueryData(plansListKey('pro-1', 'cli-1'), []);
    const { result } = await renderHook(() => useAssignTemplate('tpl-1'), { wrapper });

    await act(async () => {
      await result.current
        .mutateAsync({ clientId: 'cli-1', startsOn: null })
        .catch(() => undefined);
    });

    expect(client.getQueryState(plansListKey('pro-1', 'cli-1'))?.isInvalidated).toBe(true);
  });

  it('sin sesión rechaza sin llamar al repositorio', async () => {
    useSessionStore.getState().applySession(null);
    const { result } = await renderHook(() => useAssignTemplate('tpl-1'), { wrapper });

    await act(async () => {
      await result.current
        .mutateAsync({ clientId: 'cli-1', startsOn: null })
        .catch(() => undefined);
    });

    expect(repo.assignTemplate).not.toHaveBeenCalled();
  });
});

describe.each([
  ['usePublishPlan', usePublishPlan, 'publish'],
  ['useArchivePlan', useArchivePlan, 'archive'],
] as const)('%s (T4.17)', (_name, useTransition, method) => {
  const result = (status: PlanSummary['status']): PlanSummary => ({
    ...plan('plan-1', 'cli-1'),
    status,
  });

  it('llama al repositorio con el plan dado, devuelve el plan e invalida TODO lo de planes de la cuenta', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('pro-1'));
    repo[method].mockResolvedValue(result('active'));
    client.setQueryData(plansListKey('pro-1', 'cli-1'), []);
    client.setQueryData(plansListKey('pro-1', null), []);
    client.setQueryData(planDetailKey('pro-1', 'plan-1'), {});
    client.setQueryData(plansListKey('pro-2', 'cli-1'), []);
    const hook = await renderHook(() => useTransition('plan-1'), { wrapper });

    let updated: PlanSummary | undefined;
    await act(async () => {
      updated = await hook.result.current.mutateAsync();
    });

    expect(repo[method]).toHaveBeenCalledWith('plan-1');
    expect(updated?.status).toBe('active');
    // Publicar archiva OTRO plan del cliente y cambia este: su lista, la de plantillas y el detalle se refrescan.
    expect(client.getQueryState(plansListKey('pro-1', 'cli-1'))?.isInvalidated).toBe(true);
    expect(client.getQueryState(plansListKey('pro-1', null))?.isInvalidated).toBe(true);
    expect(client.getQueryState(planDetailKey('pro-1', 'plan-1'))?.isInvalidated).toBe(true);
    // Lo de otra cuenta no se toca.
    expect(client.getQueryState(plansListKey('pro-2', 'cli-1'))?.isInvalidated).toBe(false);
  });

  it('también invalida si falla (el servidor pudo cambiarlo antes de caer la respuesta)', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('pro-1'));
    repo[method].mockRejectedValue(new Error('boom'));
    client.setQueryData(plansListKey('pro-1', 'cli-1'), []);
    const hook = await renderHook(() => useTransition('plan-1'), { wrapper });

    await act(async () => {
      await hook.result.current.mutateAsync().catch(() => undefined);
    });

    expect(client.getQueryState(plansListKey('pro-1', 'cli-1'))?.isInvalidated).toBe(true);
  });

  it('la mutación no espera a que se refresque la lista', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('pro-1'));
    repo[method].mockResolvedValue(result('active'));
    let release: (value: readonly PlanSummary[]) => void = () => undefined;
    repo.list.mockImplementation(
      () =>
        new Promise<readonly PlanSummary[]>((resolve) => {
          release = resolve;
        }),
    );
    const hook = await renderHook(
      () => ({ list: usePlans('cli-1'), change: useTransition('plan-1') }),
      { wrapper },
    );
    await waitFor(() => {
      expect(repo.list).toHaveBeenCalledTimes(1);
    });
    await act(async () => {
      release([]);
    });
    await waitFor(() => {
      expect(hook.result.current.list.isSuccess).toBe(true);
    });
    let refetchStarted = false;
    repo.list.mockImplementation(
      () =>
        new Promise<readonly PlanSummary[]>(() => {
          refetchStarted = true;
        }),
    );

    await act(async () => {
      await hook.result.current.change.mutateAsync();
    });

    // TanStack Query avisa a React en un `setTimeout(0)`: se espera a ver el estado en lugar de leerlo justo tras la llamada.
    await waitFor(() => {
      expect(hook.result.current.change.isSuccess).toBe(true);
    });
    expect(refetchStarted).toBe(true);
  });

  it('sin sesión rechaza sin llamar al repositorio', async () => {
    useSessionStore.getState().applySession(null);
    const hook = await renderHook(() => useTransition('plan-1'), { wrapper });

    await act(async () => {
      await hook.result.current.mutateAsync().catch(() => undefined);
    });

    expect(repo[method]).not.toHaveBeenCalled();
  });
});
