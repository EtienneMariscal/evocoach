import snapshotSample from '@contracts/__tests__/fixtures/client-snapshot.json';
import { clientSnapshotSchema } from '@contracts/sync';
import type { QueryClient } from '@tanstack/react-query';
import { render, waitFor } from '@testing-library/react-native';

import { AppError } from '@/core/errors';
import { mayHavePendingSyncWrites } from '@/core/offline';
import { createTestQueryClient, QueryTestProvider } from '@/core/query/test-utils';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';
import { todayRepository } from '@/features/today/data/today-repository';
import { mealCompletionsKey } from '@/features/today/hooks/today-keys';
import { todayPlanKey } from '@/features/today/hooks/use-today-plan';
import { routineRepository } from '@/features/workouts/data/routine-repository';
import { activeRoutineKey } from '@/features/workouts/hooks/use-active-routine';

import { snapshotRepository } from '../../data/snapshot-repository';
import { snapshotMetaKey } from '../../hooks/prefetch-snapshot';
import { SyncHost } from '../SyncHost';

// Los repositorios de verdad llaman a Supabase: aquí se sustituyen y se prueba el camino completo del anfitrión hasta la caché.
jest.mock('@/features/sync/data/snapshot-repository', () => ({
  snapshotRepository: { get: jest.fn() },
}));
jest.mock('@/features/today/data/today-repository', () => ({
  todayRepository: { activeDiet: jest.fn() },
}));
jest.mock('@/features/workouts/data/routine-repository', () => ({
  routineRepository: { activeRoutine: jest.fn() },
}));
jest.mock('@/core/offline', () => ({
  ...jest.requireActual<object>('@/core/offline'),
  mayHavePendingSyncWrites: jest.fn(),
}));

const mockGet = jest.mocked(snapshotRepository.get);
const mockActiveDiet = jest.mocked(todayRepository.activeDiet);
const mockActiveRoutine = jest.mocked(routineRepository.activeRoutine);
const mockPending = jest.mocked(mayHavePendingSyncWrites);

const USER = 'cli-1';
const snapshot = clientSnapshotSchema.parse(snapshotSample);
const DIET = snapshot.plans.find((plan) => plan.kind === 'diet');
const ROUTINE = snapshot.plans.find((plan) => plan.kind === 'routine');

const oldDiet = {
  id: 'dieta-vieja',
  name: 'Dieta vieja',
  startsOn: null,
  publishedOn: '2026-12-01',
  days: [],
};
const newDiet = {
  id: DIET?.id ?? '',
  name: 'Dieta nueva',
  startsOn: null,
  publishedOn: '2026-12-01',
  days: [],
};
const routine = {
  id: ROUTINE?.id ?? '',
  name: 'Rutina',
  startsOn: null,
  publishedOn: '2026-12-01',
  days: [],
};

let client: QueryClient;

beforeEach(() => {
  client = createTestQueryClient();
  mockGet.mockReset().mockResolvedValue(snapshot);
  mockActiveDiet.mockReset().mockResolvedValue(newDiet);
  mockActiveRoutine.mockReset().mockResolvedValue(routine);
  mockPending.mockReset().mockResolvedValue(false);
  useSessionStore.setState(LOADING_SESSION);
  useSessionStore.getState().applySession(fakeAuthSession(USER));
});

afterEach(() => {
  client.clear();
});

const mount = () =>
  render(
    <QueryTestProvider client={client}>
      <SyncHost />
    </QueryTestProvider>,
  );

describe('SyncHost · prefetch del snapshot', () => {
  it('un plan nuevo aparece tras sincronizar: cambia su versión, se vuelve a leer y se apunta', async () => {
    // Lo que quedó guardado: la dieta de antes (versión 0 en el apunte) y la rutina ya al día.
    client.setQueryData(todayPlanKey(USER), oldDiet);
    client.setQueryData(activeRoutineKey(USER), routine);
    client.setQueryData(snapshotMetaKey(USER), {
      fetchedAt: '2026-12-01T10:00:00.000Z',
      from: '2026-11-24',
      to: '2026-12-08',
      plans: {
        diet: { id: 'dieta-vieja', version: 1 },
        routine: { id: ROUTINE?.id, version: ROUTINE?.version },
      },
    });

    await mount();

    await waitFor(() => {
      expect(client.getQueryData<{ name: string }>(todayPlanKey(USER))?.name).toBe('Dieta nueva');
    });
    expect(mockActiveDiet).toHaveBeenCalledTimes(1);
    expect(mockActiveRoutine).not.toHaveBeenCalled();
    await waitFor(() => {
      expect(client.getQueryData(snapshotMetaKey(USER))).toMatchObject({
        plans: { diet: { id: DIET?.id, version: DIET?.version } },
      });
    });
  });

  it('deja las marcas de comidas de la ventana en la caché para abrir «Hoy» sin red', async () => {
    await mount();

    await waitFor(() => {
      expect(client.getQueryData(mealCompletionsKey(USER, '2026-12-08'))).toHaveLength(1);
    });
    expect(client.getQueryData(mealCompletionsKey(USER, '2026-12-02'))).toEqual([]);
    expect(client.getQueryData(mealCompletionsKey(USER, '2026-12-16'))).toEqual([]);
  });

  it('sin red no toca la caché y no hace ruido: lo que había sigue ahí', async () => {
    mockGet.mockRejectedValue(new AppError('network'));
    client.setQueryData(todayPlanKey(USER), oldDiet);

    await mount();
    await waitFor(() => {
      expect(mockGet).toHaveBeenCalledTimes(1);
    });

    expect(client.getQueryData(todayPlanKey(USER))).toBe(oldDiet);
    expect(mockActiveDiet).not.toHaveBeenCalled();
    expect(client.getQueryData(snapshotMetaKey(USER))).toBeUndefined();
  });

  it('sin sesión (otra zona) no pide nada', async () => {
    useSessionStore.getState().applySession(null);

    await mount();

    expect(mockGet).not.toHaveBeenCalled();
  });
});
