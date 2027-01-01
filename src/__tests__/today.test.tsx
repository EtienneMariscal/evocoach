import { onlineManager } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { testRouter } from 'expo-router/testing-library';
import { AppState, type AppStateStatus } from 'react-native';

import '@/core/i18n';
import { AppError } from '@/core/errors';
import { formatLongDate } from '@/core/utils/format-date';
import { isoWeekday, localDateToDate, toLocalDate } from '@/core/utils/local-date';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useRecoveryStore } from '@/features/auth/hooks/recovery-store';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';
import { useToastStore } from '@/features/feedback/hooks/toast-store';
import { linksRepository } from '@/features/links/data/links-repository';
import { onboardingRepository } from '@/features/onboarding/data/onboarding-repository';
import { mealCompletionsRepository } from '@/features/today/data/meal-completions-repository';
import { todayRepository } from '@/features/today/data/today-repository';
import type { TodayDay, TodayPlan } from '@/features/today/domain/today-plan';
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

const LINKED = {
  linkId: 'link-1',
  startedAt: '2026-12-01T10:00:00Z',
  fullName: 'Ana Pérez',
  businessName: 'Nutrición Ana',
};

const NONE_TITLE = 'Todavía no tienes dieta';
const NETWORK_TEXT = 'No hay conexión. Comprueba tu red e inténtalo de nuevo.';

const BREAKFAST: TodayDay['meals'][number] = {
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
    {
      id: 'i2',
      position: 1,
      foodName: 'Plátano',
      quantityG: 120,
      kcal: 107,
      proteinG: 1.3,
      carbsG: 27.5,
      fatG: 0.4,
      fiberG: 3.1,
    },
  ],
};

/** Cantidades y kcal con decimales: se enseñan con la precisión del constructor del profesional (gramos con 2, kcal enteras). */
const SNACK: TodayDay['meals'][number] = {
  id: 'm3',
  position: 2,
  mealType: 'snack',
  label: null,
  items: [
    {
      id: 'i9',
      position: 0,
      foodName: 'Queso fresco',
      quantityG: 62.5,
      kcal: 189.6,
      proteinG: 8,
      carbsG: 2,
      fatG: 15,
      fiberG: 0,
    },
  ],
};

const LUNCH: TodayDay['meals'][number] = {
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

const day = (id: string, position: number, overrides: Partial<TodayDay> = {}): TodayDay => ({
  id,
  position,
  name: null,
  weekdays: [],
  meals: [],
  ...overrides,
});

const planOf = (days: readonly TodayDay[], overrides: Partial<TodayPlan> = {}): TodayPlan => ({
  id: 'plan-1',
  name: 'Dieta de definición',
  startsOn: null,
  publishedOn: toLocalDate(),
  days,
  ...overrides,
});

/** La fecha de hoy movida `offset` días, como `YYYY-MM-DD`: las pruebas no dependen del día en que se ejecutan. */
function localDateFromToday(offset: number): string {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  return toLocalDate(date);
}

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

/** Abre «Hoy» como lo vería un cliente con el alta completa. */
async function openToday() {
  useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
  onboarding.readState.mockResolvedValue({ completed: true, role: 'client' });
  await renderApp('/client');
  await waitFor(() => {
    expect(screen).toHavePathname('/client');
  });
}

/**
 * Intercepta los avisos de cambio de estado de la app (primer plano / segundo plano): `emit` los lanza, `listeners` cuenta las
 * suscripciones hechas y `remove` es la baja de cada una.
 */
function captureAppState() {
  const handlers: ((status: AppStateStatus) => void)[] = [];
  const remove = jest.fn();
  jest.spyOn(AppState, 'addEventListener').mockImplementation((type, handler) => {
    if (type === 'change') {
      handlers.push(handler);
    }
    return { remove };
  });
  return {
    remove,
    listeners: () => handlers.length,
    emit: (status: AppStateStatus) => {
      handlers.forEach((handler) => {
        handler(status);
      });
    },
  };
}

const ONE_DAY_MS = 24 * 60 * 60 * 1000;

afterEach(() => {
  jest.restoreAllMocks();
  onlineManager.setOnline(true);
});

// «Próxima comida» (ADR 0107) repite el nombre de la comida y de sus alimentos: los de la lista de comidas van detrás, son los últimos.
beforeEach(() => {
  mockNativeSettings();
  onboarding.readState.mockReset();
  links.myProfessional.mockReset().mockResolvedValue(LINKED);
  today.activeDiet.mockReset().mockResolvedValue(null);
  routine.activeRoutine.mockReset().mockResolvedValue(null);
  completions.forDate.mockReset().mockResolvedValue([]);
  useSessionStore.setState(LOADING_SESSION);
  useRecoveryStore.setState({ pending: false });
  useToastStore.setState({ toast: null });
});

describe('«Hoy» del cliente (T5.1)', () => {
  it('pide la dieta vigente del propio cliente', async () => {
    await openToday();

    await screen.findByText(NONE_TITLE);
    expect(today.activeDiet).toHaveBeenCalledTimes(1);
    expect(today.activeDiet).toHaveBeenCalledWith('cli-1');
  });

  it('sin dieta vigente (todavía no publicada) lo dice, y sigue enseñando a su profesional', async () => {
    await openToday();

    expect(await screen.findByText(NONE_TITLE)).toBeOnTheScreen();
    expect(
      screen.getByText(
        'Cuando tu profesional te publique una dieta, verás aquí las comidas de cada día.',
      ),
    ).toBeOnTheScreen();
    expect(await screen.findByText('Ana Pérez')).toBeOnTheScreen();
  });

  it('mientras lee, dice que carga; sin sesión de datos aún no enseña «sin dieta»', async () => {
    let resolve: (plan: TodayPlan | null) => void = () => undefined;
    today.activeDiet.mockReturnValue(
      new Promise<TodayPlan | null>((done) => {
        resolve = done;
      }),
    );

    await openToday();

    expect(await screen.findByText('Cargando tu dieta…')).toBeOnTheScreen();
    expect(screen.queryByText(NONE_TITLE)).toBeNull();
    resolve(null);
    expect(await screen.findByText(NONE_TITLE)).toBeOnTheScreen();
    expect(screen.queryByText('Cargando tu dieta…')).toBeNull();
  });

  describe('con dieta vigente', () => {
    it('enseña las comidas del día con cada alimento, su cantidad y sus kcal', async () => {
      today.activeDiet.mockResolvedValue(planOf([day('d1', 0, { meals: [BREAKFAST, LUNCH] })]));

      await openToday();

      expect(await screen.findByRole('header', { name: 'Dieta de definición' })).toBeOnTheScreen();
      expect(screen.getAllByText('Desayuno').at(-1)).toBeOnTheScreen();
      expect(screen.getAllByText('Comida fuerte · Comida').at(-1)).toBeOnTheScreen();
      expect(screen.getAllByText('Avena integral').at(-1)).toBeOnTheScreen();
      expect(screen.getByText('50 g · 190 kcal')).toBeOnTheScreen();
      expect(screen.getByText('Plátano')).toBeOnTheScreen();
      expect(screen.getByText('120 g · 107 kcal')).toBeOnTheScreen();
      expect(screen.getAllByText('Pollo con arroz').at(-1)).toBeOnTheScreen();
      expect(screen.getByText('300 g · 250 kcal')).toBeOnTheScreen();
    });

    it('las cantidades y las kcal con decimales se enseñan como en el constructor', async () => {
      today.activeDiet.mockResolvedValue(planOf([day('d1', 0, { meals: [SNACK] })]));

      await openToday();

      expect((await screen.findAllByText('Queso fresco')).at(-1)).toBeOnTheScreen();
      expect(screen.getByText('62,5 g · 190 kcal')).toBeOnTheScreen();
    });

    it('enseña los macros de cada comida y del día, con la fibra incompleta avisada', async () => {
      today.activeDiet.mockResolvedValue(planOf([day('d1', 0, { meals: [BREAKFAST, LUNCH] })]));

      await openToday();

      await screen.findByText('Dieta de definición');
      expect(
        screen.getByText(
          'Total de la comida: 297 kcal · Proteínas 7,8 g · Carbohidratos 57,5 g · Grasas 3,9 g',
        ),
      ).toBeOnTheScreen();
      expect(screen.getByText('Fibra: 8,1 g')).toBeOnTheScreen();
      expect(
        screen.getByText(
          'Total de la comida: 250 kcal · Proteínas 46,5 g · Carbohidratos 0 g · Grasas 5,4 g',
        ),
      ).toBeOnTheScreen();
      expect(screen.getByText('Fibra: sin datos')).toBeOnTheScreen();
      expect(
        screen.getByText(
          'Total del día: 547 kcal · Proteínas 54,3 g · Carbohidratos 57,5 g · Grasas 9,3 g',
        ),
      ).toBeOnTheScreen();
      expect(
        screen.getByText('Fibra: 8,1 g (incompleta: a algún alimento le falta el dato)'),
      ).toBeOnTheScreen();
    });

    it('un día sin nombre se llama «Día N» por su lugar en el plan', async () => {
      today.activeDiet.mockResolvedValue(
        planOf([day('d1', 0, { meals: [BREAKFAST] }), day('d2', 1, { meals: [LUNCH] })], {
          startsOn: localDateFromToday(-1),
        }),
      );

      await openToday();

      expect(await screen.findByText('Día 2 · día 2 de 2')).toBeOnTheScreen();
    });

    it('un día con nombre lo enseña bajo el de la dieta', async () => {
      today.activeDiet.mockResolvedValue(
        planOf([day('d1', 0, { name: 'Día de entreno', meals: [BREAKFAST] })]),
      );

      await openToday();

      expect(await screen.findByText('Día de entreno')).toBeOnTheScreen();
    });

    it('una comida sin alimentos lo dice y no enseña su total', async () => {
      today.activeDiet.mockResolvedValue(
        planOf([day('d1', 0, { meals: [{ ...LUNCH, items: [] }] })]),
      );

      await openToday();

      expect(await screen.findByText('Esta comida no tiene alimentos.')).toBeOnTheScreen();
      expect(screen.queryByText(/^Total de la comida/)).toBeNull();
      expect(screen.queryByText(/^Total del día/)).toBeNull();
    });

    it('un día sin comidas lo dice', async () => {
      today.activeDiet.mockResolvedValue(planOf([day('d1', 0)]));

      await openToday();

      expect(await screen.findByText('Este día no tiene comidas.')).toBeOnTheScreen();
    });

    it('un plan sin ningún día dice que el profesional lo está preparando', async () => {
      today.activeDiet.mockResolvedValue(planOf([]));

      await openToday();

      expect(
        await screen.findByText(
          'Tu dieta todavía no tiene comidas: tu profesional la está preparando.',
        ),
      ).toBeOnTheScreen();
    });

    it('con varios días rotan: si empezó ayer, hoy toca el segundo', async () => {
      today.activeDiet.mockResolvedValue(
        planOf(
          [
            day('d1', 0, { name: 'Lunes', meals: [BREAKFAST] }),
            day('d2', 1, { name: 'Martes', meals: [LUNCH] }),
            day('d3', 2, { name: 'Miércoles', meals: [BREAKFAST] }),
          ],
          { startsOn: localDateFromToday(-1) },
        ),
      );

      await openToday();

      expect(await screen.findByText('Martes · día 2 de 3')).toBeOnTheScreen();
      expect(screen.getAllByText('Comida fuerte · Comida').at(-1)).toBeOnTheScreen();
      expect(screen.queryByText('Desayuno')).toBeNull();
    });

    it('sin fecha de inicio cuenta desde el día de publicación: publicada hoy toca el primero', async () => {
      today.activeDiet.mockResolvedValue(
        planOf([
          day('d1', 0, { name: 'Lunes', meals: [BREAKFAST] }),
          day('d2', 1, { name: 'Martes', meals: [LUNCH] }),
        ]),
      );

      await openToday();

      expect(await screen.findByText('Lunes · día 1 de 2')).toBeOnTheScreen();
    });

    it('si aún no ha empezado, dice cuándo empieza y no enseña comidas', async () => {
      const startsOn = localDateFromToday(3);
      const startDate = localDateToDate(startsOn);
      today.activeDiet.mockResolvedValue(
        planOf([day('d1', 0, { meals: [BREAKFAST] })], { startsOn }),
      );

      await openToday();

      expect(
        await screen.findByText(
          `Tu dieta «Dieta de definición» empieza el ${formatLongDate(startDate ?? startsOn)}.`,
        ),
      ).toBeOnTheScreen();
      expect(screen.queryByText('Avena integral')).toBeNull();
    });

    it('con días de la semana fijados enseña el de hoy', async () => {
      const weekday = isoWeekday(toLocalDate()) ?? 1;
      today.activeDiet.mockResolvedValue(
        planOf([
          day('d1', 0, { name: 'Otro día', weekdays: [(weekday % 7) + 1], meals: [LUNCH] }),
          day('d2', 1, { name: 'Hoy toca', weekdays: [weekday], meals: [BREAKFAST] }),
        ]),
      );

      await openToday();

      expect(await screen.findByText('Hoy toca · día 2 de 2')).toBeOnTheScreen();
      expect(screen.getAllByText('Avena integral').at(-1)).toBeOnTheScreen();
      expect(screen.queryByText('Pollo con arroz')).toBeNull();
    });

    it('si hoy no toca ningún día de la semana fijado, lo dice', async () => {
      const weekday = isoWeekday(toLocalDate()) ?? 1;
      today.activeDiet.mockResolvedValue(
        planOf([day('d1', 0, { weekdays: [(weekday % 7) + 1], meals: [BREAKFAST] })]),
      );

      await openToday();

      expect(
        await screen.findByText('Hoy no hay comidas en tu dieta «Dieta de definición».'),
      ).toBeOnTheScreen();
      expect(screen.queryByText('Avena integral')).toBeNull();
    });
  });

  describe('el día cambia con la app abierta', () => {
    const rotating = () =>
      planOf(
        [
          day('d1', 0, { name: 'Lunes', meals: [BREAKFAST] }),
          day('d2', 1, { name: 'Martes', meals: [LUNCH] }),
        ],
        { startsOn: localDateFromToday(0) },
      );

    it('al volver la app a primer plano al día siguiente, enseña el día que toca entonces', async () => {
      today.activeDiet.mockResolvedValue(rotating());
      const app = captureAppState();
      await openToday();
      expect(await screen.findByText('Lunes · día 1 de 2')).toBeOnTheScreen();

      jest.setSystemTime(Date.now() + ONE_DAY_MS);
      await act(async () => {
        app.emit('background');
      });
      expect(screen.getByText('Lunes · día 1 de 2')).toBeOnTheScreen();
      await act(async () => {
        app.emit('active');
      });

      expect(await screen.findByText('Martes · día 2 de 2')).toBeOnTheScreen();
      expect(screen.queryByText('Lunes · día 1 de 2')).toBeNull();
    });

    it('deja de escuchar a la app al salir de «Hoy»', async () => {
      today.activeDiet.mockResolvedValue(rotating());
      const app = captureAppState();
      await openToday();
      await screen.findByText('Lunes · día 1 de 2');
      // «Hoy» y el anfitrión de la sincronización (el prefetch del snapshot, T6.8) escuchan a la app: al salir se sueltan TODOS.
      const subscribed = app.listeners();
      expect(subscribed).toBeGreaterThanOrEqual(1);
      expect(app.remove).not.toHaveBeenCalled();

      await screen.unmount();

      expect(app.remove).toHaveBeenCalledTimes(subscribed);
    });

    it('al recuperar el foco la pestaña al día siguiente, también', async () => {
      today.activeDiet.mockResolvedValue(rotating());
      await openToday();
      expect(await screen.findByText('Lunes · día 1 de 2')).toBeOnTheScreen();

      jest.setSystemTime(Date.now() + ONE_DAY_MS);
      await leaveAndReturn();

      expect(await screen.findByText('Martes · día 2 de 2')).toBeOnTheScreen();
    });
  });

  describe('si no se puede leer', () => {
    it('dice por qué y «Reintentar» lo vuelve a pedir', async () => {
      today.activeDiet
        .mockRejectedValueOnce(new AppError('network'))
        .mockResolvedValue(planOf([day('d1', 0, { meals: [BREAKFAST] })]));

      await openToday();

      expect(await screen.findByRole('alert')).toHaveTextContent(NETWORK_TEXT);
      expect(screen.queryByText(NONE_TITLE)).toBeNull();

      await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));

      expect((await screen.findAllByText('Avena integral')).at(-1)).toBeOnTheScreen();
      expect(screen.queryByRole('alert')).toBeNull();
    });

    it('cada error enseña su propio texto, no el de la red', async () => {
      today.activeDiet.mockRejectedValue(new AppError('unknown'));

      await openToday();

      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Algo ha salido mal. Inténtalo de nuevo.',
      );
      expect(screen.queryByText(NETWORK_TEXT)).toBeNull();
      expect(screen.queryByText(NONE_TITLE)).toBeNull();
    });

    it('sin red y sin datos no se queda cargando: enseña el error de red y se recupera al volver', async () => {
      today.activeDiet.mockResolvedValue(planOf([day('d1', 0, { meals: [BREAKFAST] })]));
      // «Hoy» es la primera pestaña: la red se pierde justo al leer el alta, antes de que la zona monte sus consultas.
      onboarding.readState.mockImplementation(() => {
        onlineManager.setOnline(false);
        return Promise.resolve({ completed: true, role: 'client' });
      });
      useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
      await renderApp('/client');

      // Tres avisos de red: el de la tarjeta del profesional, el de la dieta y el del entreno (las tres consultas esperan a la red).
      expect(await screen.findAllByText(NETWORK_TEXT)).toHaveLength(3);
      expect(screen.queryByText('Cargando tu dieta…')).toBeNull();
      expect(screen.queryByText('Cargando tu entreno…')).toBeNull();
      expect(today.activeDiet).not.toHaveBeenCalled();
      expect(routine.activeRoutine).not.toHaveBeenCalled();

      await act(async () => {
        onlineManager.setOnline(true);
      });

      expect((await screen.findAllByText('Avena integral')).at(-1)).toBeOnTheScreen();
      expect(screen.queryByText(NETWORK_TEXT)).toBeNull();
    });
  });

  describe('al volver a la pestaña', () => {
    it('vuelve a leer la dieta: lo que el profesional publicó entretanto aparece', async () => {
      today.activeDiet.mockResolvedValueOnce(null);
      await openToday();
      await screen.findByText(NONE_TITLE);
      expect(today.activeDiet).toHaveBeenCalledTimes(1);

      today.activeDiet.mockResolvedValue(planOf([day('d1', 0, { meals: [BREAKFAST] })]));
      await leaveAndReturn();

      expect((await screen.findAllByText('Avena integral')).at(-1)).toBeOnTheScreen();
      expect(today.activeDiet).toHaveBeenCalledTimes(2);
      expect(screen.queryByText(NONE_TITLE)).toBeNull();
    });

    it('si vuelve otra vez mientras relee, no reinicia la lectura que ya está en curso', async () => {
      const first = planOf([day('d1', 0, { meals: [BREAKFAST] })]);
      today.activeDiet.mockResolvedValueOnce(first);
      await openToday();
      await screen.findAllByText('Avena integral');
      expect(today.activeDiet).toHaveBeenCalledTimes(1);

      let finish: (plan: TodayPlan | null) => void = () => undefined;
      today.activeDiet.mockReturnValue(
        new Promise<TodayPlan | null>((done) => {
          finish = done;
        }),
      );
      await leaveAndReturn();
      await waitFor(() => {
        expect(today.activeDiet).toHaveBeenCalledTimes(2);
      });
      await leaveAndReturn();

      expect(today.activeDiet).toHaveBeenCalledTimes(2);
      await act(async () => {
        finish(planOf([day('d1', 0, { meals: [LUNCH] })]));
      });
      expect((await screen.findAllByText('Pollo con arroz')).at(-1)).toBeOnTheScreen();
    });
  });
});
