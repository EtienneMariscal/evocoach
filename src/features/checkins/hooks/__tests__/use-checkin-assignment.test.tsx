import type { QueryClient } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { AppError } from '@/core/errors';
import { createTestQueryClient, QueryTestProvider } from '@/core/query/test-utils';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';

import { checkinAssignmentRepository } from '../../data/assignment-repository';
import type { CheckinAssignment } from '../../domain/assignment';
import {
  useAssignCheckin,
  useCheckinAssignment,
  useClearCheckinAssignment,
} from '../use-checkin-assignment';
import { checkinAssignmentKey, checkinsKey, checkinTemplatesKey } from '../use-checkins';

jest.mock('../../data/assignment-repository', () => ({
  checkinAssignmentRepository: { read: jest.fn(), assign: jest.fn(), clear: jest.fn() },
}));

const repo = jest.mocked(checkinAssignmentRepository);

const PRO = 'pro-1';
const CLIENT = 'cli-1';
const ASSIGNMENT: CheckinAssignment = { templateId: 't-1', templateName: 'Semanal', weekday: 2 };

let client: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return <QueryTestProvider client={client}>{children}</QueryTestProvider>;
}

beforeEach(() => {
  client = createTestQueryClient();
  for (const fn of Object.values(repo)) {
    fn.mockReset();
  }
  repo.read.mockResolvedValue(ASSIGNMENT);
  repo.assign.mockResolvedValue(undefined);
  repo.clear.mockResolvedValue(undefined);
  useSessionStore.setState(LOADING_SESSION);
  useSessionStore.getState().applySession(fakeAuthSession(PRO));
});

afterEach(() => {
  client.clear();
  useSessionStore.setState(LOADING_SESSION);
});

describe('la clave', () => {
  it('cuelga de la cuenta y del cliente, dentro de la familia que invalidan las escrituras', () => {
    expect(checkinAssignmentKey(PRO, CLIENT)).toEqual(['checkins', PRO, 'assignment', CLIENT]);
    expect(checkinAssignmentKey(PRO, CLIENT).slice(0, 2)).toEqual(checkinsKey(PRO));
  });
});

describe('useCheckinAssignment', () => {
  it('lee la asignación de ESE cliente y la deja en su clave', async () => {
    const { result } = await renderHook(() => useCheckinAssignment(CLIENT), { wrapper });

    await waitFor(() => {
      expect(result.current.data).toEqual(ASSIGNMENT);
    });
    expect(repo.read).toHaveBeenCalledWith(CLIENT);
    expect(client.getQueryData(checkinAssignmentKey(PRO, CLIENT))).toEqual(ASSIGNMENT);
  });

  it('un cliente sin asignación llega como null (no como error)', async () => {
    repo.read.mockResolvedValue(null);

    const { result } = await renderHook(() => useCheckinAssignment(CLIENT), { wrapper });

    await waitFor(() => {
      expect(result.current.data).toBeNull();
    });
    expect(result.current.isError).toBe(false);
  });

  it('cada cliente tiene su propia caché', async () => {
    client.setQueryData(checkinAssignmentKey(PRO, 'otro'), null);

    const { result } = await renderHook(() => useCheckinAssignment(CLIENT), { wrapper });

    await waitFor(() => {
      expect(result.current.data).toEqual(ASSIGNMENT);
    });
    expect(client.getQueryData(checkinAssignmentKey(PRO, 'otro'))).toBeNull();
  });

  it('sin sesión no lee nada', async () => {
    useSessionStore.setState(LOADING_SESSION);

    await renderHook(() => useCheckinAssignment(CLIENT), { wrapper });

    expect(repo.read).not.toHaveBeenCalled();
  });
});

function useWrites() {
  return { assign: useAssignCheckin(CLIENT), clear: useClearCheckinAssignment(CLIENT) };
}

describe('useAssignCheckin', () => {
  it('manda el cliente, la plantilla y el día al repositorio', async () => {
    const { result } = await renderHook(useWrites, { wrapper });

    await act(async () => {
      await result.current.assign.mutateAsync({ templateId: 't-2', weekday: 5 });
    });

    expect(repo.assign).toHaveBeenCalledTimes(1);
    expect(repo.assign).toHaveBeenCalledWith(CLIENT, { templateId: 't-2', weekday: 5 });
  });

  it('al terminar, vuelve a leer todo lo de cuestionarios de la cuenta', async () => {
    client.setQueryData(checkinAssignmentKey(PRO, CLIENT), ASSIGNMENT);
    client.setQueryData(checkinTemplatesKey(PRO), []);
    const { result } = await renderHook(useWrites, { wrapper });

    await act(async () => {
      await result.current.assign.mutateAsync({ templateId: 't-2', weekday: 5 });
    });

    expect(client.getQueryState(checkinAssignmentKey(PRO, CLIENT))?.isInvalidated).toBe(true);
    expect(client.getQueryState(checkinTemplatesKey(PRO))?.isInvalidated).toBe(true);
  });

  it('también si falla, y el fallo llega a quien llama', async () => {
    repo.assign.mockRejectedValue(new AppError('conflict'));
    client.setQueryData(checkinAssignmentKey(PRO, CLIENT), ASSIGNMENT);
    const { result } = await renderHook(useWrites, { wrapper });

    await act(async () => {
      await expect(
        result.current.assign.mutateAsync({ templateId: 't-2', weekday: 5 }),
      ).rejects.toMatchObject({ code: 'conflict' });
    });

    expect(client.getQueryState(checkinAssignmentKey(PRO, CLIENT))?.isInvalidated).toBe(true);
  });

  it('sin sesión falla con auth y no escribe', async () => {
    useSessionStore.setState(LOADING_SESSION);
    const { result } = await renderHook(useWrites, { wrapper });

    await act(async () => {
      await expect(
        result.current.assign.mutateAsync({ templateId: 't-2', weekday: 5 }),
      ).rejects.toMatchObject({ code: 'auth' });
    });

    expect(repo.assign).not.toHaveBeenCalled();
  });

  it('no termina hasta releer la asignación (así la pantalla no ofrece actuar con lo de antes)', async () => {
    const { result } = await renderHook(
      () => ({ read: useCheckinAssignment(CLIENT), writes: useWrites() }),
      { wrapper },
    );
    await waitFor(() => {
      expect(result.current.read.data).toEqual(ASSIGNMENT);
    });
    let finishRead: (value: CheckinAssignment | null) => void = () => undefined;
    repo.read.mockReturnValue(
      new Promise<CheckinAssignment | null>((resolve) => {
        finishRead = resolve;
      }),
    );

    let done = false;
    await act(async () => {
      void result.current.writes.assign.mutateAsync({ templateId: 't-2', weekday: 5 }).then(() => {
        done = true;
      });
      await Promise.resolve();
    });
    expect(repo.assign).toHaveBeenCalledTimes(1);
    expect(done).toBe(false);

    await act(async () => {
      finishRead({ templateId: 't-2', templateName: 'Quincenal', weekday: 5 });
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(done).toBe(true);
    });
    await waitFor(() => {
      expect(result.current.read.data).toEqual({
        templateId: 't-2',
        templateName: 'Quincenal',
        weekday: 5,
      });
    });
  });
});

describe('useClearCheckinAssignment', () => {
  it('manda el cliente al repositorio y vuelve a leer', async () => {
    client.setQueryData(checkinAssignmentKey(PRO, CLIENT), ASSIGNMENT);
    const { result } = await renderHook(useWrites, { wrapper });

    await act(async () => {
      await result.current.clear.mutateAsync();
    });

    expect(repo.clear).toHaveBeenCalledTimes(1);
    expect(repo.clear).toHaveBeenCalledWith(CLIENT);
    expect(client.getQueryState(checkinAssignmentKey(PRO, CLIENT))?.isInvalidated).toBe(true);
  });

  it('también invalida si falla, y sin sesión falla con auth sin escribir', async () => {
    repo.clear.mockRejectedValue(new AppError('not_linked'));
    client.setQueryData(checkinAssignmentKey(PRO, CLIENT), ASSIGNMENT);
    const { result } = await renderHook(useWrites, { wrapper });

    await act(async () => {
      await expect(result.current.clear.mutateAsync()).rejects.toMatchObject({
        code: 'not_linked',
      });
    });
    expect(client.getQueryState(checkinAssignmentKey(PRO, CLIENT))?.isInvalidated).toBe(true);

    repo.clear.mockClear();
    useSessionStore.setState(LOADING_SESSION);
    const signedOut = await renderHook(useWrites, { wrapper });
    await act(async () => {
      await expect(signedOut.result.current.clear.mutateAsync()).rejects.toMatchObject({
        code: 'auth',
      });
    });
    expect(repo.clear).not.toHaveBeenCalled();
  });
});
