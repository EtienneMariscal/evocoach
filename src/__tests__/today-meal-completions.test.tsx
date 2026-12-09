import { onlineManager } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { testRouter } from 'expo-router/testing-library';
import { AppState, type AppStateStatus } from 'react-native';

import '@/core/i18n';
import { AppError } from '@/core/errors';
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
import type { MealCompletion } from '@/features/today/domain/meal-completions';
import type { TodayMeal, TodayPlan } from '@/features/today/domain/today-plan';
import { mealCompletionsKey } from '@/features/today/hooks/today-keys';
import { routineRepository } from '@/features/workouts/data/routine-repository';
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
jest.mock('@/features/today/data/meal-completions-repository', () => ({
  mealCompletionsRepository: { forDate: jest.fn(), markDone: jest.fn(), unmark: jest.fn() },
}));
jest.mock('@/features/workouts/data/routine-repository', () => ({
  routineRepository: { activeRoutine: jest.fn() },
}));
jest.mock('@/core/utils/uuid', () => ({ uuidv7: jest.fn() }));

const onboarding = jest.mocked(onboardingRepository);
const links = jest.mocked(linksRepository);
const today = jest.mocked(todayRepository);
const completions = jest.mocked(mealCompletionsRepository);
const routine = jest.mocked(routineRepository);
const { uuidv7 } = jest.requireMock<{ uuidv7: jest.Mock }>('@/core/utils/uuid');

const NETWORK_TEXT = 'No hay conexión. Comprueba tu red e inténtalo de nuevo.';
const LOCAL_STORAGE_TEXT = 'No se ha podido guardar en este dispositivo. Inténtalo de nuevo.';
const BREAKFAST_BOX = 'Marcar «Desayuno» como hecha';
const LUNCH_BOX = 'Marcar «Comida fuerte · Comida» como hecha';
const ONE_DAY_MS = 24 * 60 * 60 * 1000;

const BREAKFAST: TodayMeal = {
  id: 'm1',
  position: 0,
  mealType: 'breakfast',
  label: null,
  items: [
    {
      id: 'i1',
      position: 0,
      foodName: 'Avena integral',
      quantityG: 50,
      kcal: 190,
      proteinG: 6.5,
      carbsG: 30,
      fatG: 3.5,
      fiberG: 5,
    },
  ],
};

const LUNCH: TodayMeal = {
  id: 'm2',
  position: 1,
  mealType: 'lunch',
  label: 'Comida fuerte',
  items: [
    {
      id: 'i3',
      position: 0,
      foodName: 'Pollo con arroz',
      quantityG: 300,
      kcal: 250,
      proteinG: 46.5,
      carbsG: 0,
      fatG: 5.4,
      fiberG: null,
    },
  ],
};

const PLAN: TodayPlan = {
  id: 'plan-1',
  name: 'Dieta de definición',
  startsOn: null,
  publishedOn: toLocalDate(),
  days: [{ id: 'd1', position: 0, name: null, weekdays: [], meals: [BREAKFAST, LUNCH] }],
};

/** El «servidor»: lo marcado por día. Lo que se escribe se guarda y se devuelve al releer (también tras «reabrir la app»). */
let server: Map<string, readonly MealCompletion[]>;

const done = (id: string, mealId: string): MealCompletion => ({ id, mealId, status: 'done' });

function useFakeServer() {
  server = new Map();
  completions.forDate.mockImplementation((_userId, date) =>
    Promise.resolve(server.get(date) ?? []),
  );
  completions.markDone.mockImplementation((input) => {
    const others = (server.get(input.localDate) ?? []).filter((c) => c.mealId !== input.mealId);
    server.set(input.localDate, [...others, done(input.id, input.mealId)]);
    return Promise.resolve();
  });
  completions.unmark.mockImplementation((input) => {
    server.set(
      input.localDate,
      (server.get(input.localDate) ?? []).filter((mark) => mark.mealId !== input.mealId),
    );
    return Promise.resolve();
  });
}

/** La PRÓXIMA escritura de «hecha» espera a `release()`; al soltarla se aplica al servidor (o falla con `error`). */
function holdNextMarkDone() {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const apply = completions.markDone.getMockImplementation();
  completions.markDone.mockImplementationOnce(async (input) => {
    await gate;
    return apply?.(input);
  });
  return release;
}

async function openToday() {
  useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
  onboarding.readState.mockResolvedValue({ completed: true, role: 'client' });
  const { queryClient } = await renderApp('/client');
  await waitFor(() => {
    expect(screen).toHavePathname('/client');
  });
  return queryClient;
}

const breakfastBox = () => screen.findByRole('checkbox', { name: BREAKFAST_BOX });
const lunchBox = () => screen.findByRole('checkbox', { name: LUNCH_BOX });

/** Sale de «Hoy» a otra pestaña y vuelve: el foco vuelve a «Hoy». */
async function leaveAndReturn() {
  await testRouter.navigate('/client/check-in');
  await waitFor(() => {
    expect(screen).toHavePathname('/client/check-in');
  });
  await testRouter.navigate('/client');
  await waitFor(() => {
    expect(screen).toHavePathname('/client');
  });
}

/** Intercepta los avisos de cambio de estado de la app (primer plano / segundo plano). */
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

afterEach(() => {
  jest.restoreAllMocks();
  onlineManager.setOnline(true);
});

beforeEach(() => {
  mockNativeSettings();
  onboarding.readState.mockReset();
  links.myProfessional.mockReset().mockResolvedValue({
    linkId: 'link-1',
    startedAt: '2026-12-01T10:00:00Z',
    fullName: 'Ana Pérez',
    businessName: 'Nutrición Ana',
  });
  today.activeDiet.mockReset().mockResolvedValue(PLAN);
  routine.activeRoutine.mockReset().mockResolvedValue(null);
  completions.forDate.mockReset();
  completions.markDone.mockReset();
  completions.unmark.mockReset();
  useFakeServer();
  let counter = 0;
  uuidv7.mockReset().mockImplementation(() => `uuid-${(counter += 1)}`);
  useSessionStore.setState(LOADING_SESSION);
  useRecoveryStore.setState({ pending: false });
  useToastStore.setState({ toast: null });
});

describe('marcar comidas como hechas en «Hoy» (T5.2)', () => {
  it('cada comida del día lleva su casilla, sin marcar', async () => {
    await openToday();

    expect(await breakfastBox()).not.toBeChecked();
    expect(await lunchBox()).not.toBeChecked();
  });

  it('lee lo marcado del día del dispositivo y de la propia cuenta', async () => {
    await openToday();

    await breakfastBox();
    expect(completions.forDate).toHaveBeenCalledTimes(1);
    expect(completions.forDate).toHaveBeenCalledWith('cli-1', toLocalDate());
  });

  it('lo que ya estaba marcado sale marcado al abrir, y lo demás no', async () => {
    server.set(toLocalDate(), [done('c-1', 'm1')]);

    await openToday();

    expect(await breakfastBox()).toBeChecked();
    expect(await lunchBox()).not.toBeChecked();
  });

  it('una comida marcada como omitida (otro dispositivo) no sale como hecha', async () => {
    server.set(toLocalDate(), [{ id: 'c-1', mealId: 'm1', status: 'skipped' }]);

    await openToday();

    expect(await breakfastBox()).not.toBeChecked();
  });

  it('al tocar la casilla se marca al instante, antes de que el servidor responda, y se guarda', async () => {
    await openToday();
    const box = await breakfastBox();
    const release = holdNextMarkDone();

    await fireEvent.press(box);

    await waitFor(() => {
      expect(box).toBeChecked();
    });
    await waitFor(() => {
      expect(completions.markDone).toHaveBeenCalledTimes(1);
    });
    expect(completions.markDone).toHaveBeenCalledWith({
      id: 'uuid-1',
      clientId: 'cli-1',
      mealId: 'm1',
      localDate: toLocalDate(),
      clientUpdatedAt: expect.stringMatching(
        /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/,
      ) as string,
    });
    // Aún no ha llegado al servidor, y la otra comida no se ha tocado.
    expect(server.get(toLocalDate())).toBeUndefined();
    expect(await lunchBox()).not.toBeChecked();
    release();
    await waitFor(() => {
      expect(server.get(toLocalDate())).toEqual([done('uuid-1', 'm1')]);
    });
    expect(box).toBeChecked();
  });

  it('volver a tocarla la desmarca y guarda un borrado por comida y día', async () => {
    server.set(toLocalDate(), [done('c-1', 'm1')]);
    await openToday();
    const box = await breakfastBox();
    expect(box).toBeChecked();

    await fireEvent.press(box);

    await waitFor(() => {
      expect(box).not.toBeChecked();
    });
    await waitFor(() => {
      expect(completions.unmark).toHaveBeenCalledWith({
        clientId: 'cli-1',
        mealId: 'm1',
        localDate: toLocalDate(),
        clientUpdatedAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/) as string,
      });
    });
    expect(completions.markDone).not.toHaveBeenCalled();
    await waitFor(() => {
      expect(server.get(toLocalDate())).toEqual([]);
    });
  });

  it('el estado persiste al reabrir la app', async () => {
    await openToday();
    await fireEvent.press(await breakfastBox());
    await waitFor(() => {
      expect(server.get(toLocalDate())).toEqual([done('uuid-1', 'm1')]);
    });

    // «Reabrir»: se desmonta todo y se monta de cero, con la caché vacía; lo marcado solo puede venir del servidor.
    await screen.unmount();
    await openToday();

    expect(await breakfastBox()).toBeChecked();
    expect(await lunchBox()).not.toBeChecked();
  });

  it('marcar una y luego otra deja las dos marcadas', async () => {
    await openToday();

    await fireEvent.press(await breakfastBox());
    await fireEvent.press(await lunchBox());

    await waitFor(() => {
      expect(server.get(toLocalDate())).toEqual([done('uuid-1', 'm1'), done('uuid-2', 'm2')]);
    });
    await waitFor(() => {
      expect(screen.getByRole('checkbox', { name: BREAKFAST_BOX })).toBeChecked();
    });
    expect(screen.getByRole('checkbox', { name: LUNCH_BOX })).toBeChecked();
  });

  describe('si no se puede guardar', () => {
    it('sin red avisa, deja la casilla como estaba y no ofrece nada que no funcione', async () => {
      completions.markDone.mockRejectedValueOnce(new AppError('network'));
      await openToday();
      const box = await breakfastBox();

      await fireEvent.press(box);

      expect(await screen.findByText(NETWORK_TEXT)).toBeOnTheScreen();
      await waitFor(() => {
        expect(box).not.toBeChecked();
      });
      expect(server.get(toLocalDate())).toBeUndefined();
    });

    it('con el sistema sin conexión la marca se guarda (la escritura es local) y la casilla sigue marcada, sin aviso', async () => {
      await openToday();
      const box = await breakfastBox();
      await act(async () => {
        onlineManager.setOnline(false);
      });

      await fireEvent.press(box);

      await waitFor(() => {
        expect(completions.markDone).toHaveBeenCalledTimes(1);
      });
      await waitFor(() => {
        expect(box).toBeChecked();
      });
      expect(screen.queryByText(NETWORK_TEXT)).toBeNull();
    });

    it('si no se pudo guardar en el dispositivo (local_storage) lo avisa y deja la casilla sin marcar', async () => {
      completions.markDone.mockRejectedValueOnce(new AppError('local_storage'));
      await openToday();
      const box = await breakfastBox();

      await fireEvent.press(box);

      expect(await screen.findByText(LOCAL_STORAGE_TEXT)).toBeOnTheScreen();
      await waitFor(() => {
        expect(box).not.toBeChecked();
      });
    });

    it('«Reintentar» lo guarda con el mismo id', async () => {
      completions.markDone.mockRejectedValueOnce(new AppError('network'));
      await openToday();
      const box = await breakfastBox();
      await fireEvent.press(box);
      await screen.findByText(NETWORK_TEXT);

      await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));

      await waitFor(() => {
        expect(server.get(toLocalDate())).toEqual([done('uuid-1', 'm1')]);
      });
      expect(completions.markDone).toHaveBeenCalledTimes(2);
      await waitFor(() => {
        expect(box).toBeChecked();
      });
      expect(screen.queryByText(NETWORK_TEXT)).toBeNull();
    });

    it('un fallo de una comida no deshace la otra que sí se guardó', async () => {
      await openToday();
      const release = holdNextMarkDone();
      completions.markDone.mockRejectedValueOnce(new AppError('network'));
      // La primera espera; la segunda falla en cuanto le toca. Se tocan las dos antes de soltar nada.
      const lunch = await lunchBox();
      const breakfast = await breakfastBox();
      await fireEvent.press(breakfast);
      await fireEvent.press(lunch);
      release();

      expect(await screen.findByText(NETWORK_TEXT)).toBeOnTheScreen();
      await waitFor(() => {
        expect(lunch).not.toBeChecked();
      });
      expect(breakfast).toBeChecked();
      expect(server.get(toLocalDate())).toEqual([done('uuid-1', 'm1')]);
    });
  });

  describe('mientras no se sabe qué hay marcado', () => {
    it('las casillas están desactivadas hasta que se lee, y luego se pueden usar', async () => {
      let finish: (marks: readonly MealCompletion[]) => void = () => undefined;
      completions.forDate.mockReturnValueOnce(
        new Promise<readonly MealCompletion[]>((resolve) => {
          finish = resolve;
        }),
      );
      await openToday();

      const box = await breakfastBox();
      expect(box).toBeDisabled();
      await fireEvent.press(box);
      expect(completions.markDone).not.toHaveBeenCalled();
      await act(async () => {
        finish([done('c-1', 'm2')]);
      });

      await waitFor(() => {
        expect(box).toBeEnabled();
      });
      expect(await lunchBox()).toBeChecked();
    });

    it('si no se puede leer, lo dice con «Reintentar» y se recupera al reintentar', async () => {
      completions.forDate.mockRejectedValueOnce(new AppError('network'));
      await openToday();

      expect(
        await screen.findByText(`No se ha podido leer lo que llevas marcado hoy. ${NETWORK_TEXT}`),
      ).toBeOnTheScreen();
      expect(await breakfastBox()).toBeDisabled();
      // El aviso es una alerta para el lector de pantalla.
      expect(screen.getByRole('alert')).toBeOnTheScreen();
      server.set(toLocalDate(), [done('c-1', 'm1')]);

      await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));

      await waitFor(() => {
        expect(screen.queryByText(/No se ha podido leer lo que llevas marcado hoy/)).toBeNull();
      });
      expect(await breakfastBox()).toBeChecked();
      expect(await breakfastBox()).toBeEnabled();
    });

    it('sin ningún fallo no enseña aviso alguno', async () => {
      await openToday();

      await breakfastBox();
      expect(screen.queryByText(/No se ha podido leer lo que llevas marcado hoy/)).toBeNull();
    });

    it('sin red al abrir no se queda cargando: lo dice y se recupera al volver la red', async () => {
      // La red se pierde justo al leer la dieta, antes de que las casillas pidan lo marcado: esa consulta queda en pausa.
      today.activeDiet.mockImplementationOnce(() => {
        onlineManager.setOnline(false);
        return Promise.resolve(PLAN);
      });
      await openToday();

      expect(
        await screen.findByText(`No se ha podido leer lo que llevas marcado hoy. ${NETWORK_TEXT}`),
      ).toBeOnTheScreen();
      expect(completions.forDate).not.toHaveBeenCalled();
      expect(await breakfastBox()).toBeDisabled();
      server.set(toLocalDate(), [done('c-1', 'm1')]);

      await act(async () => {
        onlineManager.setOnline(true);
      });

      await waitFor(() => {
        expect(screen.queryByText(/No se ha podido leer lo que llevas marcado hoy/)).toBeNull();
      });
      expect(await breakfastBox()).toBeChecked();
      expect(await breakfastBox()).toBeEnabled();
    });

    it('un fallo al releer con las marcas ya leídas no enseña aviso ni quita las casillas', async () => {
      server.set(toLocalDate(), [done('c-1', 'm1')]);
      const queryClient = await openToday();
      const box = await breakfastBox();
      await waitFor(() => {
        expect(box).toBeChecked();
      });
      completions.forDate.mockRejectedValueOnce(new AppError('network'));

      await leaveAndReturn();

      // Esperar a que la relectura haya FALLADO de verdad (con las marcas viejas aún en la caché), no solo a que haya empezado.
      await waitFor(() => {
        expect(queryClient.getQueryState(mealCompletionsKey('cli-1', toLocalDate()))?.status).toBe(
          'error',
        );
      });
      expect(completions.forDate).toHaveBeenCalledTimes(2);
      // Con timers falsos, la pantalla recibe el aviso de React Query en el siguiente avance del reloj: sin esto la comprobación
      // de «no hay aviso» pasaría antes de que el aviso pudiera pintarse.
      await act(async () => {
        await jest.advanceTimersByTimeAsync(100);
      });
      expect(screen.queryByText(/No se ha podido leer lo que llevas marcado hoy/)).toBeNull();
      expect(screen.getByRole('checkbox', { name: BREAKFAST_BOX })).toBeChecked();
      expect(screen.getByRole('checkbox', { name: BREAKFAST_BOX })).toBeEnabled();
    });
  });

  describe('al volver a la pestaña y al cambiar el día', () => {
    it('vuelve a leer lo marcado: lo que se marcó desde otro móvil aparece', async () => {
      await openToday();
      expect(await breakfastBox()).not.toBeChecked();
      expect(completions.forDate).toHaveBeenCalledTimes(1);
      server.set(toLocalDate(), [done('c-9', 'm1')]);

      await leaveAndReturn();

      await waitFor(() => {
        expect(screen.getByRole('checkbox', { name: BREAKFAST_BOX })).toBeChecked();
      });
      expect(completions.forDate).toHaveBeenCalledTimes(2);
    });

    it('al día siguiente las casillas salen sin marcar: lo de ayer no cuenta hoy', async () => {
      server.set(toLocalDate(), [done('c-1', 'm1'), done('c-2', 'm2')]);
      const app = captureAppState();
      await openToday();
      expect(await breakfastBox()).toBeChecked();
      const tomorrow = toLocalDate(new Date(Date.now() + ONE_DAY_MS));

      jest.setSystemTime(Date.now() + ONE_DAY_MS);
      await act(async () => {
        app.emit('active');
      });

      await waitFor(() => {
        expect(completions.forDate).toHaveBeenLastCalledWith('cli-1', tomorrow);
      });
      await waitFor(() => {
        expect(screen.getByRole('checkbox', { name: BREAKFAST_BOX })).not.toBeChecked();
      });
      expect(screen.getByRole('checkbox', { name: LUNCH_BOX })).not.toBeChecked();
    });
  });

  it('un día sin comidas no enseña casillas', async () => {
    today.activeDiet.mockResolvedValue({
      ...PLAN,
      days: [{ id: 'd1', position: 0, name: null, weekdays: [], meals: [] }],
    });

    await openToday();

    expect(await screen.findByText('Este día no tiene comidas.')).toBeOnTheScreen();
    expect(screen.queryByRole('checkbox')).toBeNull();
  });
});
