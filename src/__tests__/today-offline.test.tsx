import { onlineManager } from '@tanstack/react-query';
import { act, screen, waitFor } from '@testing-library/react-native';
import { AppState, type AppStateStatus } from 'react-native';

import '@/core/i18n';
import { AppError } from '@/core/errors';
import {
  CACHE_DATABASE_MIGRATIONS,
  createQueryCacheStore,
  type QueryCacheStoreHandle,
} from '@/core/offline';
import { migrateDatabase } from '@/core/offline/database-schema';
import { wrapConnection } from '@/core/offline/sql-database';
import { deleteQueryCacheStore, openQueryCacheStore } from '@/core/offline/runtime';
import { toLocalDate } from '@/core/utils/local-date';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useRecoveryStore } from '@/features/auth/hooks/recovery-store';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';
import { useToastStore } from '@/features/feedback/hooks/toast-store';
import { linksRepository } from '@/features/links/data/links-repository';
import { onboardingRepository } from '@/features/onboarding/data/onboarding-repository';
import { mealCompletionsRepository } from '@/features/today/data/meal-completions-repository';
import { todayRepository } from '@/features/today/data/today-repository';
import type { TodayPlan } from '@/features/today/domain/today-plan';
import { routineRepository } from '@/features/workouts/data/routine-repository';
import { createNodeSqliteConnection } from '@/testing/node-sqlite';
import { renderApp } from '@/testing/render-app';
import { mockNativeSettings } from '@/ui/test-utils';

jest.mock('@/features/onboarding/data/onboarding-repository', () => ({
  onboardingRepository: {
    readState: jest.fn(),
    previewInvitation: jest.fn(),
    completeOnboarding: jest.fn(),
    recordConsent: jest.fn(),
  },
}));
jest.mock('@/features/links/data/links-repository', () => ({
  linksRepository: { myProfessional: jest.fn(), redeem: jest.fn(), endLink: jest.fn() },
}));
jest.mock('@/features/today/data/today-repository', () => ({
  todayRepository: { activeDiet: jest.fn() },
}));
jest.mock('@/features/workouts/data/routine-repository', () => ({
  routineRepository: { activeRoutine: jest.fn() },
}));
jest.mock('@/features/today/data/meal-completions-repository', () => ({
  mealCompletionsRepository: { forDate: jest.fn(), markDone: jest.fn(), unmark: jest.fn() },
}));

const onboarding = jest.mocked(onboardingRepository);
const links = jest.mocked(linksRepository);
const today = jest.mocked(todayRepository);
const routine = jest.mocked(routineRepository);
const completions = jest.mocked(mealCompletionsRepository);
const open = jest.mocked(openQueryCacheStore);
const remove = jest.mocked(deleteQueryCacheStore);

const LINKED = {
  linkId: 'link-1',
  startedAt: '2026-12-01T10:00:00Z',
  fullName: 'Ana Pérez',
  businessName: 'Nutrición Ana',
};

const planOf = (food: string): TodayPlan => ({
  id: 'plan-1',
  name: 'Dieta de definición',
  startsOn: null,
  publishedOn: toLocalDate(),
  days: [
    {
      id: 'd1',
      position: 0,
      name: null,
      weekdays: [],
      meals: [
        {
          id: 'm1',
          position: 0,
          mealType: 'breakfast',
          label: null,
          items: [
            {
              id: 'i1',
              position: 0,
              foodName: food,
              quantityG: 50,
              kcal: 190,
              proteinG: 6.5,
              carbsG: 30,
              fatG: 3.5,
              fiberG: 5,
            },
          ],
        },
      ],
    },
  ],
});

/** Intercepta los avisos de cambio de estado de la app para poder llevarla a segundo plano. */
function captureAppState() {
  const handlers: ((status: AppStateStatus) => void)[] = [];
  jest.spyOn(AppState, 'addEventListener').mockImplementation((type, handler) => {
    if (type === 'change') {
      handlers.push(handler);
    }
    return { remove: jest.fn() };
  });
  return {
    emit: (status: AppStateStatus) => {
      handlers.forEach((handler) => {
        handler(status);
      });
    },
  };
}

/** Una base de caché de verdad (SQL de `node:sqlite`) que sobrevive a «cerrar la app» dentro de la prueba. */
async function newDiskCache(): Promise<QueryCacheStoreHandle> {
  const db = wrapConnection(createNodeSqliteConnection());
  await migrateDatabase(db, CACHE_DATABASE_MIGRATIONS);
  return createQueryCacheStore(db);
}

const offline = () => {
  const failure = () => Promise.reject(new AppError('network'));
  onboarding.readState.mockImplementation(failure);
  links.myProfessional.mockImplementation(failure);
  today.activeDiet.mockImplementation(failure);
  routine.activeRoutine.mockImplementation(failure);
  completions.forDate.mockImplementation(failure);
};

afterEach(() => {
  jest.restoreAllMocks();
  onlineManager.setOnline(true);
});

// «Próxima comida» (ADR 0107) repite el nombre de la comida y de sus alimentos: los de la lista de comidas van detrás, son los últimos.
beforeEach(() => {
  mockNativeSettings();
  onboarding.readState.mockReset().mockResolvedValue({ completed: true, role: 'client' });
  links.myProfessional.mockReset().mockResolvedValue(LINKED);
  today.activeDiet.mockReset().mockResolvedValue(planOf('Avena integral'));
  routine.activeRoutine.mockReset().mockResolvedValue(null);
  completions.forDate.mockReset().mockResolvedValue([]);
  remove.mockReset().mockResolvedValue(undefined);
  open.mockReset();
  useSessionStore.setState(LOADING_SESSION);
  useRecoveryStore.setState({ pending: false });
  useToastStore.setState({ toast: null });
});

describe('«Hoy» sin conexión desde la caché del disco (T6.7)', () => {
  it('un arranque en frío en modo avión enseña la dieta y a su profesional tal como se vieron la última vez', async () => {
    const disk = await newDiskCache();
    open.mockResolvedValue(disk);
    const appState = captureAppState();

    // 1. Sesión con red: «Hoy» se lee del servidor y, al irse la app a segundo plano, se guarda en el disco.
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    const first = await renderApp('/client', { persistedCache: true });
    expect((await screen.findAllByText('Avena integral')).at(-1)).toBeOnTheScreen();
    expect(await screen.findByText('Ana Pérez')).toBeOnTheScreen();
    await act(async () => {
      appState.emit('background');
      await Promise.resolve();
    });
    await waitFor(async () => {
      expect(await disk.load()).not.toBeNull();
    });
    const dump = JSON.parse((await disk.load()) ?? '{}') as { queries: { key: string[] }[] };
    expect(dump.queries.map((query) => query.key[0]).sort()).toEqual(
      expect.arrayContaining(['links', 'onboarding', 'today']),
    );
    await first.unmount();

    // 2. «Se mata la app» y se abre en modo avión: ni una consulta puede llegar al servidor.
    offline();
    onlineManager.setOnline(false);
    useSessionStore.setState(LOADING_SESSION);
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    const second = await renderApp('/client', { persistedCache: true });

    expect((await screen.findAllByText('Avena integral')).at(-1)).toBeOnTheScreen();
    expect(screen.getByRole('header', { name: 'Dieta de definición' })).toBeOnTheScreen();
    expect(await screen.findByText('Ana Pérez')).toBeOnTheScreen();
    expect(screen).toHavePathname('/client');
    // Sin pantalla de «sin conexión» ni de «cargando»: lo guardado es lo que se ve.
    expect(screen.queryByText('Cargando tu dieta…')).toBeNull();
    expect(
      screen.queryByText('No hay conexión. Comprueba tu red e inténtalo de nuevo.'),
    ).toBeNull();
    expect(second.queryClient.getQueryCache().getAll().length).toBeGreaterThan(0);
  });

  it('al volver la red, lo restaurado se vuelve a pedir y la pantalla enseña lo nuevo', async () => {
    const disk = await newDiskCache();
    open.mockResolvedValue(disk);
    const appState = captureAppState();

    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    const first = await renderApp('/client', { persistedCache: true });
    expect((await screen.findAllByText('Avena integral')).at(-1)).toBeOnTheScreen();
    await act(async () => {
      appState.emit('background');
      await Promise.resolve();
    });
    await waitFor(async () => {
      expect(await disk.load()).not.toBeNull();
    });
    await first.unmount();

    // El profesional cambió el plan mientras tanto.
    today.activeDiet.mockReset().mockResolvedValue(planOf('Yogur natural'));
    onlineManager.setOnline(false);
    useSessionStore.setState(LOADING_SESSION);
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    await renderApp('/client', { persistedCache: true });
    expect((await screen.findAllByText('Avena integral')).at(-1)).toBeOnTheScreen();

    await act(async () => {
      onlineManager.setOnline(true);
    });

    expect((await screen.findAllByText('Yogur natural')).at(-1)).toBeOnTheScreen();
    expect(screen.queryByText('Avena integral')).toBeNull();
  });

  it('si la caché de otra cuenta quedó en el disco, no se enseña nada suyo', async () => {
    const disk = await newDiskCache();
    open.mockResolvedValue(disk);
    const appState = captureAppState();

    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    const first = await renderApp('/client', { persistedCache: true });
    expect((await screen.findAllByText('Avena integral')).at(-1)).toBeOnTheScreen();
    await act(async () => {
      appState.emit('background');
      await Promise.resolve();
    });
    await waitFor(async () => {
      expect(await disk.load()).not.toBeNull();
    });
    await first.unmount();

    // Otra persona abre la app en el mismo móvil (y, por lo que sea, el disco aún tenía lo de la anterior).
    today.activeDiet.mockReset().mockResolvedValue(null);
    onboarding.readState.mockResolvedValue({ completed: true, role: 'client' });
    useSessionStore.setState(LOADING_SESSION);
    useSessionStore.getState().applySession(fakeAuthSession('cli-2'));
    await renderApp('/client', { persistedCache: true });

    expect(await screen.findByText('Todavía no tienes dieta')).toBeOnTheScreen();
    expect(screen.queryByText('Avena integral')).toBeNull();
  });
});
