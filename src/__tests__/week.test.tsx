import { onlineManager } from '@tanstack/react-query';
import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { testRouter } from 'expo-router/testing-library';

import '@/core/i18n';
// Se cargan aquí las pantallas de `week`, `today` y `workouts`: la primera prueba que llega a «Plan» las transformaría con la caché de
// Jest fría (el CI siempre empieza así) y pasaría de los 5 s de una prueba. Al recoger el fichero no hay límite por prueba.
import '@/features/week';
import '@/features/today';
import '@/features/workouts';
import { AppError } from '@/core/errors';
import errorsTexts from '@/core/i18n/locales/es/errors.json';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useRecoveryStore } from '@/features/auth/hooks/recovery-store';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';
import { useToastStore } from '@/features/feedback/hooks/toast-store';
import { linksRepository } from '@/features/links/data/links-repository';
import { onboardingRepository } from '@/features/onboarding/data/onboarding-repository';
import { mealCompletionsRepository } from '@/features/today/data/meal-completions-repository';
import { todayRepository } from '@/features/today/data/today-repository';
import type { MealMark } from '@/features/today/domain/meal-completions';
import type { TodayDay, TodayMeal, TodayPlan } from '@/features/today/domain/today-plan';
import { routineRepository } from '@/features/workouts/data/routine-repository';
import { workoutSessionsRepository } from '@/features/workouts/data/workout-sessions-repository';
import type { WorkoutDay, WorkoutPlan } from '@/features/workouts/domain/routine';
import { renderApp } from '@/testing/render-app';
import { lightTheme } from '@/ui/theme';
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
  mealCompletionsRepository: {
    forDate: jest.fn(),
    forPeriod: jest.fn(),
    markDone: jest.fn(),
    unmark: jest.fn(),
  },
}));
jest.mock('@/features/workouts/data/routine-repository', () => ({
  routineRepository: { activeRoutine: jest.fn() },
}));
jest.mock('@/features/workouts/data/workout-sessions-repository', () => ({
  workoutSessionsRepository: {
    read: jest.fn(),
    openFor: jest.fn(),
    start: jest.fn(),
    saveSet: jest.fn(),
    removeSet: jest.fn(),
    finish: jest.fn(),
    discard: jest.fn(),
    recentCompleted: jest.fn(),
    history: jest.fn(),
    completedDays: jest.fn(),
  },
}));

const onboarding = jest.mocked(onboardingRepository);
const links = jest.mocked(linksRepository);
const today = jest.mocked(todayRepository);
const completions = jest.mocked(mealCompletionsRepository);
const routine = jest.mocked(routineRepository);
const sessions = jest.mocked(workoutSessionsRepository);

// El reloj fijo: el miércoles 9 de diciembre de 2026 a mediodía. Las pruebas no dependen del día en que se ejecutan.
const NOW = new Date(2026, 11, 9, 12, 0, 0);
const LOADING_TEXT = 'Cargando tu semana…';
const NONE_TITLE = 'Todavía no tienes plan';
const RETRY = 'Reintentar';

const meal = (id: string, position: number, mealType: TodayMeal['mealType']): TodayMeal => ({
  id,
  position,
  mealType,
  label: null,
  items: [],
});

const dietDay = (id: string, position: number, overrides: Partial<TodayDay>): TodayDay => ({
  id,
  position,
  name: null,
  weekdays: [],
  meals: [],
  ...overrides,
});

/** Dos días que rotan desde el lunes 30 de noviembre: «Día fuerte» (2 comidas), «Día 2» (1 comida), «Día fuerte»… */
const DIET: TodayPlan = {
  id: 'diet-1',
  name: 'Definición',
  startsOn: null,
  publishedOn: '2026-11-30',
  days: [
    dietDay('dd1', 0, {
      name: 'Día fuerte',
      meals: [meal('m1', 0, 'breakfast'), meal('m2', 1, 'lunch')],
    }),
    dietDay('dd2', 1, { meals: [meal('m3', 0, 'dinner')] }),
  ],
};

const workoutDay = (id: string, position: number, weekdays: number[]): WorkoutDay => ({
  id,
  position,
  name: null,
  weekdays,
  exercises: [],
});

/** Lunes y miércoles el primer día, viernes el segundo. */
const FIXED_ROUTINE: WorkoutPlan = {
  id: 'routine-1',
  name: 'Fuerza',
  startsOn: null,
  publishedOn: '2026-11-30',
  days: [workoutDay('wd1', 0, [1, 3]), workoutDay('wd2', 1, [5])],
};

/** Tres sesiones sin día fijo: tres entrenos por semana. */
const QUOTA_ROUTINE: WorkoutPlan = {
  ...FIXED_ROUTINE,
  days: [workoutDay('wd1', 0, []), workoutDay('wd2', 1, []), workoutDay('wd3', 2, [])],
};

const mark = (
  mealId: string,
  localDate: string,
  status: MealMark['status'] = 'done',
): MealMark => ({
  mealId,
  localDate,
  status,
});

/** Lo que el cliente lleva marcado de la semana: el lunes la cena, el martes el desayuno (y se saltó la comida). */
const MARKS: readonly MealMark[] = [
  mark('m3', '2026-12-07'),
  mark('m1', '2026-12-08'),
  mark('m2', '2026-12-08', 'skipped'),
];

/** «Plan» (la pestaña) desde «Hoy», como lo vería un cliente con el alta completa. */
async function openPlan() {
  useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
  onboarding.readState.mockResolvedValue({ completed: true, role: 'client' });
  await renderApp('/client');
  await waitFor(() => {
    expect(screen).toHavePathname('/client');
  });
  await testRouter.navigate('/client/plan');
  await waitFor(() => {
    expect(screen).toHavePathname('/client/plan');
  });
}

/** Sale de «Plan» a otra pestaña y vuelve: el foco vuelve a «Plan». */
async function leaveAndReturn() {
  await testRouter.navigate('/client/check-in');
  await waitFor(() => {
    expect(screen).toHavePathname('/client/check-in');
  });
  await testRouter.navigate('/client/plan');
  await waitFor(() => {
    expect(screen).toHavePathname('/client/plan');
  });
}

const dayMeals = (date: string) => screen.getByTestId(`week-day-${date}-meals`);
/** El signo de un estado va oculto al lector de pantalla: se busca con los elementos ocultos. */
const signOf = (testID: string) => screen.queryByTestId(testID, { includeHiddenElements: true });
const FEEDBACK = lightTheme.color.feedback;
const TEXT = lightTheme.color.text;
const dayWorkout = (date: string) => screen.getByTestId(`week-day-${date}-workout`);

beforeEach(() => {
  jest.useFakeTimers({ now: NOW });
  mockNativeSettings();
  onboarding.readState.mockReset();
  links.myProfessional.mockReset().mockResolvedValue(null);
  today.activeDiet.mockReset().mockResolvedValue(DIET);
  completions.forDate.mockReset().mockResolvedValue([]);
  completions.forPeriod.mockReset().mockResolvedValue(MARKS);
  routine.activeRoutine.mockReset().mockResolvedValue(FIXED_ROUTINE);
  sessions.openFor.mockReset().mockResolvedValue(null);
  sessions.recentCompleted.mockReset().mockResolvedValue([]);
  sessions.completedDays.mockReset().mockResolvedValue(['2026-12-07']);
  useSessionStore.setState(LOADING_SESSION);
  useRecoveryStore.setState({ pending: false });
  useToastStore.setState({ toast: null });
});

afterEach(() => {
  jest.restoreAllMocks();
  onlineManager.setOnline(true);
});

/** Las cuatro lecturas de la pestaña, con lo que devuelven cuando van bien: cualquiera que falte o falle deja a «Plan» sin semana. */
const READS: readonly (readonly [string, () => jest.Mock, unknown])[] = [
  ['la dieta', () => today.activeDiet, DIET],
  ['la rutina', () => routine.activeRoutine, FIXED_ROUTINE],
  ['lo marcado', () => completions.forPeriod, MARKS],
  ['los entrenos', () => sessions.completedDays, ['2026-12-07']],
];

describe('la pestaña Plan (T5.9)', () => {
  describe('con dieta y rutina', () => {
    it('lee lo marcado y los entrenos de los últimos ocho días: los siete hasta ayer y hoy', async () => {
      await openPlan();
      await screen.findByTestId('week-adherence');

      expect(completions.forPeriod).toHaveBeenCalledWith('cli-1', '2026-12-02', '2026-12-09');
      expect(sessions.completedDays).toHaveBeenCalledWith('cli-1', '2026-12-02', '2026-12-09');
    });

    it('enseña la adherencia de los siete días hasta ayer con su nivel en palabras', async () => {
      await openPlan();

      // 11 comidas planificadas (2 hechas) y 3 entrenos (1 hecho): 3 de 14.
      expect(await screen.findByTestId('week-adherence-percent')).toHaveTextContent('21 %');
      expect(screen.getByTestId('week-adherence-level')).toHaveTextContent('Adherencia baja');
      // El estado no va solo por color: signo, palabras y tono.
      expect(signOf('week-adherence-mark')).toHaveTextContent('✕');
      expect(screen.getByTestId('week-adherence-level')).toHaveStyle({ color: FEEDBACK.danger });
      expect(screen.getByTestId('week-adherence-meals')).toHaveTextContent('Comidas: 2 de 11');
      expect(screen.getByTestId('week-adherence-workouts')).toHaveTextContent('Entrenos: 1 de 3');
      expect(
        within(screen.getByTestId('week-adherence')).getByText('Últimos 7 días, hasta ayer'),
      ).toBeOnTheScreen();
    });

    it('enseña los siete días de lunes a domingo y marca el de hoy', async () => {
      await openPlan();
      await screen.findByTestId('week-adherence');

      for (const [date, title] of [
        ['2026-12-07', 'Lunes 7'],
        ['2026-12-08', 'Martes 8'],
        ['2026-12-09', 'Miércoles 9'],
        ['2026-12-10', 'Jueves 10'],
        ['2026-12-11', 'Viernes 11'],
        ['2026-12-12', 'Sábado 12'],
        ['2026-12-13', 'Domingo 13'],
      ] as const) {
        expect(within(screen.getByTestId(`week-day-${date}`)).getByText(title)).toBeOnTheScreen();
      }
      expect(screen.getByTestId('week-day-2026-12-09-today')).toHaveTextContent('Hoy');
      expect(screen.queryByTestId('week-day-2026-12-08-today')).toBeNull();
    });

    it('cada día dice qué día de la dieta toca y cuántas comidas lleva', async () => {
      await openPlan();
      await screen.findByTestId('week-adherence');

      // Lunes: «Día 2» (sin nombre), 1 de 1. Martes: «Día fuerte», 1 de 2 (una omitida no cuenta).
      expect(dayMeals('2026-12-07')).toHaveTextContent('Día 2: 1 de 1 comida');
      expect(dayMeals('2026-12-08')).toHaveTextContent('Día fuerte: 1 de 2 comidas');
      // Hoy lleva 0 de 1; los que vienen solo dicen cuántas comidas tocarán.
      expect(dayMeals('2026-12-09')).toHaveTextContent('Día 2: 0 de 1 comida');
      expect(dayMeals('2026-12-10')).toHaveTextContent('Día fuerte: 2 comidas');
      expect(dayMeals('2026-12-11')).toHaveTextContent('Día 2: 1 comida');
    });

    it('un día con todas sus comidas hechas lleva el signo de hecho; uno a medias, hoy o futuro, no', async () => {
      await openPlan();
      await screen.findByTestId('week-adherence');

      expect(signOf('week-day-2026-12-07-meals-mark')).toHaveTextContent('✓');
      expect(dayMeals('2026-12-07')).toHaveStyle({ color: FEEDBACK.success });
      for (const date of ['2026-12-08', '2026-12-09', '2026-12-10']) {
        expect(signOf(`week-day-${date}-meals-mark`)).toBeNull();
        expect(dayMeals(date)).toHaveStyle({ color: TEXT.secondary });
      }
    });

    it('el título de la semana y el aviso de hoy son legibles', async () => {
      await openPlan();
      await screen.findByTestId('week-adherence');

      expect(screen.getByRole('header', { name: 'Esta semana' })).toBeOnTheScreen();
      expect(screen.getByRole('header', { name: 'Cómo lo llevas' })).toBeOnTheScreen();
    });

    it('sin rutina no hay línea de entrenos, ni en la adherencia ni en los días', async () => {
      routine.activeRoutine.mockResolvedValue(null);
      sessions.completedDays.mockResolvedValue([]);

      await openPlan();
      await screen.findByTestId('week-adherence');

      expect(screen.queryByTestId('week-adherence-workouts')).toBeNull();
      expect(screen.queryByTestId('week-quota')).toBeNull();
      expect(screen.queryByTestId('week-day-2026-12-07-workout')).toBeNull();
      expect(screen.getByTestId('week-adherence-meals')).toHaveTextContent('Comidas: 2 de 11');
    });

    it('cada día dice si tocaba entrenar y si se hizo', async () => {
      await openPlan();
      await screen.findByTestId('week-adherence');

      // Toca lunes, miércoles y viernes. El lunes se entrenó; el miércoles (hoy) y el viernes aún no llegaron.
      expect(dayWorkout('2026-12-07')).toHaveTextContent('Entreno hecho');
      expect(signOf('week-day-2026-12-07-workout-mark')).toHaveTextContent('✓');
      expect(dayWorkout('2026-12-07')).toHaveStyle({ color: FEEDBACK.success });
      expect(signOf('week-day-2026-12-09-workout-mark')).toBeNull();
      expect(dayWorkout('2026-12-09')).toHaveStyle({ color: TEXT.secondary });
      expect(dayWorkout('2026-12-09')).toHaveTextContent('Entreno por hacer');
      expect(dayWorkout('2026-12-11')).toHaveTextContent('Entreno por hacer');
      // Un día en que no tocaba ni se entrenó no tiene línea de entreno.
      expect(screen.queryByTestId('week-day-2026-12-08-workout')).toBeNull();
      expect(screen.queryByTestId('week-quota')).toBeNull();
    });

    it('un entreno que tocaba y no se hizo dice «sin hacer», y uno de un día que no tocaba cuenta como hecho', async () => {
      sessions.completedDays.mockResolvedValue(['2026-12-08']);

      await openPlan();
      await screen.findByTestId('week-adherence');

      expect(screen.queryByTestId('week-day-2026-12-07-workout')).not.toBeNull();
      expect(dayWorkout('2026-12-07')).toHaveTextContent('Entreno sin hacer');
      expect(dayWorkout('2026-12-08')).toHaveTextContent('Entreno hecho');
    });

    it('todo hecho es una adherencia alta', async () => {
      completions.forPeriod.mockResolvedValue(
        ['02', '04', '06', '08']
          .flatMap((day) => [mark('m1', `2026-12-${day}`), mark('m2', `2026-12-${day}`)])
          .concat(['03', '05', '07'].map((day) => mark('m3', `2026-12-${day}`))),
      );
      sessions.completedDays.mockResolvedValue(['2026-12-02', '2026-12-04', '2026-12-07']);

      await openPlan();

      expect(await screen.findByTestId('week-adherence-percent')).toHaveTextContent('100 %');
      expect(screen.getByTestId('week-adherence-level')).toHaveTextContent('Adherencia alta');
      expect(signOf('week-adherence-mark')).toHaveTextContent('✓');
      expect(screen.getByTestId('week-adherence-level')).toHaveStyle({ color: FEEDBACK.success });
    });

    it('lo que va de hoy no cambia la adherencia: acaba ayer', async () => {
      completions.forPeriod.mockResolvedValue([...MARKS, mark('m3', '2026-12-09')]);

      await openPlan();

      expect(await screen.findByTestId('week-adherence-percent')).toHaveTextContent('21 %');
      // Pero sí se ve en la fila de hoy.
      expect(dayMeals('2026-12-09')).toHaveTextContent('Día 2: 1 de 1 comida');
    });
  });

  describe('con una rutina sin días fijados (cuota semanal, ADR 0056)', () => {
    beforeEach(() => {
      today.activeDiet.mockResolvedValue(null);
      routine.activeRoutine.mockResolvedValue(QUOTA_ROUTINE);
      completions.forPeriod.mockResolvedValue([]);
      sessions.completedDays.mockResolvedValue(['2026-12-07', '2026-12-07', '2026-12-08']);
    });

    it('enseña los entrenos de la semana contra la cuota: un día con dos entrenos cuenta una vez', async () => {
      await openPlan();

      expect(await screen.findByTestId('week-quota')).toHaveTextContent(
        'Entrenos de esta semana: 2 de 3',
      );
      // Sin cumplir la cuota no hay signo de hecho.
      expect(signOf('week-quota-mark')).toBeNull();
      expect(screen.getByTestId('week-quota-text')).toHaveStyle({ color: TEXT.secondary });
      expect(dayWorkout('2026-12-07')).toHaveTextContent('Entreno hecho');
      expect(dayWorkout('2026-12-08')).toHaveTextContent('Entreno hecho');
      // Ningún día «toca»: no hay «por hacer» ni «sin hacer».
      expect(screen.queryByText('Entreno por hacer')).toBeNull();
      expect(screen.queryByText('Entreno sin hacer')).toBeNull();
    });

    it('la adherencia cuenta la cuota, sin pasar de ella', async () => {
      await openPlan();

      expect(await screen.findByTestId('week-adherence-percent')).toHaveTextContent('67 %');
      expect(screen.getByTestId('week-adherence-level')).toHaveTextContent('Adherencia media');
      expect(signOf('week-adherence-mark')).toHaveTextContent('–');
      expect(screen.getByTestId('week-adherence-level')).toHaveStyle({ color: FEEDBACK.warning });
      expect(screen.getByTestId('week-adherence-workouts')).toHaveTextContent('Entrenos: 2 de 3');
      // Sin dieta no hay comidas que contar, ni línea de comidas en los días.
      expect(screen.queryByTestId('week-adherence-meals')).toBeNull();
      expect(screen.queryByTestId('week-day-2026-12-07-meals')).toBeNull();
    });

    it('con la cuota cumplida lo dice igual y no pasa de ella', async () => {
      sessions.completedDays.mockResolvedValue([
        '2026-12-07',
        '2026-12-08',
        '2026-12-09',
        '2026-12-02',
      ]);

      await openPlan();

      const quota = await screen.findByTestId('week-quota');
      expect(within(quota).getByText('Entrenos de esta semana: 3 de 3')).toBeOnTheScreen();
      expect(signOf('week-quota-mark')).toHaveTextContent('✓');
      expect(screen.getByTestId('week-quota-text')).toHaveStyle({ color: FEEDBACK.success });
    });
  });

  describe('sin plan, o aún sin nada que puntuar', () => {
    it('sin dieta ni rutina dice que todavía no hay plan', async () => {
      today.activeDiet.mockResolvedValue(null);
      routine.activeRoutine.mockResolvedValue(null);

      await openPlan();

      expect(await screen.findByTestId('week-none')).toBeOnTheScreen();
      expect(screen.getByText(NONE_TITLE)).toBeOnTheScreen();
      expect(screen.queryByTestId('week-adherence')).toBeNull();
      expect(screen.queryByTestId('week-day-2026-12-07')).toBeNull();
    });

    it('con un plan publicado hoy enseña la semana pero aún no hay porcentaje', async () => {
      today.activeDiet.mockResolvedValue({ ...DIET, publishedOn: '2026-12-09' });
      routine.activeRoutine.mockResolvedValue(null);

      await openPlan();

      expect(await screen.findByTestId('week-adherence-nothing')).toBeOnTheScreen();
      expect(screen.getByText('Últimos 7 días, hasta ayer')).toBeOnTheScreen();
      expect(screen.queryByTestId('week-adherence-percent')).toBeNull();
      // Los días anteriores a la publicación no tenían comidas; hoy sí.
      expect(dayMeals('2026-12-08')).toHaveTextContent('Sin comidas planificadas');
      expect(dayMeals('2026-12-09')).toHaveTextContent('Día fuerte: 0 de 2 comidas');
    });

    it('una dieta con un día sin comidas lo dice', async () => {
      today.activeDiet.mockResolvedValue({
        ...DIET,
        days: [dietDay('dd1', 0, { name: 'Libre', weekdays: [], meals: [] })],
      });
      routine.activeRoutine.mockResolvedValue(null);

      await openPlan();
      await screen.findByTestId('week-adherence');

      expect(dayMeals('2026-12-08')).toHaveTextContent('Libre: sin comidas');
    });
  });

  describe('cargando y fallando', () => {
    it.each(READS)('mientras lee %s dice que carga', async (_name, read) => {
      read().mockReturnValue(new Promise(() => undefined));

      await openPlan();

      expect(await screen.findByText(LOADING_TEXT)).toBeOnTheScreen();
      expect(screen.queryByTestId('week-none')).toBeNull();
      expect(screen.queryByTestId('week-adherence')).toBeNull();
    });

    it.each(READS)(
      'si falla %s, dice el fallo con el texto de su código y «Reintentar» lo vuelve a pedir',
      async (_name, read, ok) => {
        read().mockRejectedValue(new AppError('forbidden'));

        await openPlan();

        // «Hoy» comparte la dieta y la rutina y puede enseñar el mismo fallo: se mira dentro de «Plan».
        const plan = await screen.findByTestId('week-screen');
        expect(await within(plan).findByText(errorsTexts.forbidden)).toBeOnTheScreen();
        expect(within(plan).queryByText(LOADING_TEXT)).toBeNull();
        expect(within(plan).queryByTestId('week-none')).toBeNull();
        // Sin nada leído el fallo se ve en la propia pantalla: no hace falta, ni se repite, un aviso.
        expect(screen.queryByTestId('toast')).toBeNull();
        const reads = read().mock.calls.length;
        read().mockResolvedValue(ok);
        await fireEvent.press(within(plan).getByRole('button', { name: RETRY }));

        expect(await within(plan).findByTestId('week-adherence')).toBeOnTheScreen();
        expect(read().mock.calls.length).toBeGreaterThan(reads);
      },
    );

    it('sin red lo dice como «sin conexión», nunca como «cargando»', async () => {
      useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
      onboarding.readState.mockResolvedValue({ completed: true, role: 'client' });
      // Desde el principio: «Hoy» ya lee la semana (ADR 0105) y, si pudiera, «Plan» la tendría.
      sessions.completedDays.mockRejectedValue(new AppError('network'));
      await renderApp('/client');
      await waitFor(() => {
        expect(screen).toHavePathname('/client');
      });
      onlineManager.setOnline(false);

      await testRouter.navigate('/client/plan');

      expect(await screen.findByText(errorsTexts.network)).toBeOnTheScreen();
      expect(screen.queryByText(LOADING_TEXT)).toBeNull();
      expect(screen.getByRole('button', { name: RETRY })).toBeOnTheScreen();
    });

    it('un refresco que falla con la semana ya leída la deja y avisa, y el aviso deja reintentar', async () => {
      await openPlan();
      await screen.findByTestId('week-adherence');
      completions.forPeriod.mockRejectedValueOnce(new AppError('server'));

      await leaveAndReturn();

      expect(await screen.findByText(errorsTexts.server)).toBeOnTheScreen();
      expect(screen.getByTestId('week-adherence-percent')).toHaveTextContent('21 %');
      const reads = completions.forPeriod.mock.calls.length;
      await fireEvent.press(
        within(screen.getByTestId('toast')).getByRole('button', { name: RETRY }),
      );
      await waitFor(() => {
        expect(completions.forPeriod.mock.calls.length).toBeGreaterThan(reads);
      });
      expect(screen.getByTestId('week-adherence-percent')).toBeOnTheScreen();
    });
  });

  describe('al recuperar el foco', () => {
    it('vuelve a leer lo marcado y los entrenos, y la semana se pone al día', async () => {
      await openPlan();
      expect(await screen.findByTestId('week-adherence-percent')).toHaveTextContent('21 %');
      const markReads = completions.forPeriod.mock.calls.length;
      const trainedReads = sessions.completedDays.mock.calls.length;
      // Desde otro móvil se terminó un entreno y se marcó una comida del viernes pasado.
      completions.forPeriod.mockResolvedValue([...MARKS, mark('m1', '2026-12-04')]);
      sessions.completedDays.mockResolvedValue(['2026-12-07', '2026-12-04']);

      await leaveAndReturn();

      await waitFor(() => {
        expect(completions.forPeriod.mock.calls.length).toBeGreaterThan(markReads);
        expect(sessions.completedDays.mock.calls.length).toBeGreaterThan(trainedReads);
      });
      await waitFor(() => {
        expect(screen.getByTestId('week-adherence-workouts')).toHaveTextContent('Entrenos: 2 de 3');
      });
      expect(screen.getByTestId('week-adherence-meals')).toHaveTextContent('Comidas: 3 de 11');
    });

    it('vuelve a leer la dieta y la rutina que publicó el profesional', async () => {
      await openPlan();
      await screen.findByTestId('week-adherence');
      const dietReads = today.activeDiet.mock.calls.length;
      const routineReads = routine.activeRoutine.mock.calls.length;

      await leaveAndReturn();

      await waitFor(() => {
        expect(today.activeDiet.mock.calls.length).toBeGreaterThan(dietReads);
        expect(routine.activeRoutine.mock.calls.length).toBeGreaterThan(routineReads);
      });
    });
  });
});
