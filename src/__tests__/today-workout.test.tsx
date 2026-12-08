import { onlineManager } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { testRouter } from 'expo-router/testing-library';
import { Linking } from 'react-native';

import '@/core/i18n';
import { AppError } from '@/core/errors';
import { formatLongDate } from '@/core/utils/format-date';
import { localDateToDate, toLocalDate } from '@/core/utils/local-date';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useRecoveryStore } from '@/features/auth/hooks/recovery-store';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';
import { useToastStore } from '@/features/feedback/hooks/toast-store';
import { linksRepository } from '@/features/links/data/links-repository';
import { onboardingRepository } from '@/features/onboarding/data/onboarding-repository';
import { todayRepository } from '@/features/today/data/today-repository';
import { routineRepository } from '@/features/workouts/data/routine-repository';
import { workoutSessionsRepository } from '@/features/workouts/data/workout-sessions-repository';
import type { WorkoutDay, WorkoutExercise, WorkoutPlan } from '@/features/workouts/domain/routine';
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
// «Empezar entreno» (T5.4) pregunta si hay uno en curso al abrir un día: aquí no hay ninguno.
jest.mock('@/features/workouts/data/workout-sessions-repository', () => ({
  workoutSessionsRepository: { openFor: jest.fn() },
}));

const onboarding = jest.mocked(onboardingRepository);
const links = jest.mocked(linksRepository);
const today = jest.mocked(todayRepository);
const routine = jest.mocked(routineRepository);
const sessions = jest.mocked(workoutSessionsRepository);

const LINKED = {
  linkId: 'link-1',
  startedAt: '2026-12-01T10:00:00Z',
  fullName: 'Ana Pérez',
  businessName: 'Entrenos Ana',
};

const NETWORK_TEXT = 'No hay conexión. Comprueba tu red e inténtalo de nuevo.';
const UNKNOWN_TEXT = 'Algo ha salido mal. Inténtalo de nuevo.';
const VIDEO_URL = 'https://example.com/press-banca';

// Un reloj fijo (miércoles 9 de diciembre de 2026): qué día toca hoy no depende del día en que se ejecutan las pruebas.
const NOW = new Date(2026, 11, 9, 12, 0, 0);
const TODAY_WEEKDAY = 3;
const OTHER_WEEKDAY = 4;

const BENCH: WorkoutExercise = {
  id: 'e1',
  position: 0,
  name: 'Press banca',
  sets: 4,
  repsMin: 6,
  repsMax: 8,
  restSeconds: 120,
  targetRpe: 8.5,
  notes: 'Pausa de un segundo en el pecho.',
  info: {
    muscleGroup: 'Pecho',
    equipment: 'Barra',
    instructions: 'Baja la barra al pecho y empuja.',
    videoUrl: VIDEO_URL,
  },
};

const DIPS: WorkoutExercise = {
  id: 'e2',
  position: 1,
  name: 'Fondos',
  sets: 3,
  repsMin: 10,
  repsMax: 10,
  restSeconds: null,
  targetRpe: null,
  notes: null,
  info: null,
};

const day = (id: string, position: number, overrides: Partial<WorkoutDay> = {}): WorkoutDay => ({
  id,
  position,
  name: null,
  weekdays: [],
  exercises: [],
  ...overrides,
});

const planOf = (
  days: readonly WorkoutDay[],
  overrides: Partial<WorkoutPlan> = {},
): WorkoutPlan => ({
  id: 'plan-1',
  name: 'Fuerza',
  startsOn: null,
  publishedOn: '2026-12-01',
  days,
  ...overrides,
});

/** Una rutina con un día que toca HOY (por su día de la semana) con dos ejercicios. */
const todaysPlan = () =>
  planOf([day('d1', 0, { name: 'Empuje', weekdays: [TODAY_WEEKDAY], exercises: [BENCH, DIPS] })]);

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

/** Abre «Hoy», toca la tarjeta del entreno de hoy y espera la pantalla del día. */
async function openTodaysDay() {
  await openToday();
  await fireEvent.press(
    await screen.findByRole('button', { name: 'Abrir el entreno de hoy: Empuje, 2 ejercicios' }),
  );
  await screen.findByTestId('workout-day');
}

beforeEach(() => {
  jest.useFakeTimers({ now: NOW });
  mockNativeSettings();
  onboarding.readState.mockReset();
  links.myProfessional.mockReset().mockResolvedValue(LINKED);
  today.activeDiet.mockReset().mockResolvedValue(null);
  routine.activeRoutine.mockReset().mockResolvedValue(null);
  sessions.openFor.mockReset().mockResolvedValue(null);
  useSessionStore.setState(LOADING_SESSION);
  useRecoveryStore.setState({ pending: false });
  useToastStore.setState({ toast: null });
});

afterEach(() => {
  jest.restoreAllMocks();
  onlineManager.setOnline(true);
});

describe('«Hoy»: el entreno (T5.3)', () => {
  it('pide la rutina vigente del propio cliente', async () => {
    await openToday();

    await waitFor(() => {
      expect(routine.activeRoutine).toHaveBeenCalledTimes(1);
    });
    expect(routine.activeRoutine).toHaveBeenCalledWith('cli-1');
  });

  it('sin rutina vigente no enseña nada del entreno (la dieta ya dice que no hay plan)', async () => {
    await openToday();

    expect(await screen.findByText('Todavía no tienes dieta')).toBeOnTheScreen();
    await waitFor(() => {
      expect(routine.activeRoutine).toHaveBeenCalled();
    });
    expect(screen.queryByText('Cargando tu entreno…')).toBeNull();
    expect(screen.queryByText('Tu entreno de hoy')).toBeNull();
    expect(screen.queryByText(/Tu rutina/)).toBeNull();
  });

  it('mientras lee, dice que carga; sin datos aún no enseña nada más', async () => {
    let resolve: (plan: WorkoutPlan | null) => void = () => undefined;
    routine.activeRoutine.mockReturnValue(
      new Promise<WorkoutPlan | null>((done) => {
        resolve = done;
      }),
    );

    await openToday();

    expect(await screen.findByText('Cargando tu entreno…')).toBeOnTheScreen();
    resolve(todaysPlan());
    expect(await screen.findByText('Tu entreno de hoy')).toBeOnTheScreen();
    expect(screen.queryByText('Cargando tu entreno…')).toBeNull();
  });

  it('una rutina sin días lo dice', async () => {
    routine.activeRoutine.mockResolvedValue(planOf([]));

    await openToday();

    expect(
      await screen.findByText(
        'Tu rutina «Fuerza» todavía no tiene días: tu profesional la está preparando.',
      ),
    ).toBeOnTheScreen();
  });

  it('una rutina que aún no ha empezado dice cuándo empieza', async () => {
    const date = new Date();
    date.setDate(date.getDate() + 10);
    const startsOn = toLocalDate(date);
    routine.activeRoutine.mockResolvedValue(
      planOf([day('d1', 0, { weekdays: [TODAY_WEEKDAY], exercises: [BENCH] })], { startsOn }),
    );

    await openToday();

    const parsed = localDateToDate(startsOn);
    expect(
      await screen.findByText(
        `Tu rutina «Fuerza» empieza el ${parsed === null ? startsOn : formatLongDate(parsed)}.`,
      ),
    ).toBeOnTheScreen();
    expect(screen.queryByText('Tu entreno de hoy')).toBeNull();
  });

  describe('con un día que toca hoy', () => {
    it('enseña una tarjeta con el nombre del día y cuántos ejercicios lleva', async () => {
      routine.activeRoutine.mockResolvedValue(todaysPlan());

      await openToday();

      expect(await screen.findByText('Tu entreno de hoy')).toBeOnTheScreen();
      expect(screen.getByText('Empuje')).toBeOnTheScreen();
      expect(screen.getByText('Fuerza · 2 ejercicios')).toBeOnTheScreen();
    });

    it('con un solo ejercicio, en singular', async () => {
      routine.activeRoutine.mockResolvedValue(
        planOf([day('d1', 0, { name: 'Empuje', weekdays: [TODAY_WEEKDAY], exercises: [BENCH] })]),
      );

      await openToday();

      expect(await screen.findByText('Fuerza · 1 ejercicio')).toBeOnTheScreen();
      expect(
        screen.getByRole('button', { name: 'Abrir el entreno de hoy: Empuje, 1 ejercicio' }),
      ).toBeOnTheScreen();
    });

    it('un día sin nombre se llama «Día N» por su lugar en la rutina', async () => {
      routine.activeRoutine.mockResolvedValue(
        planOf([
          day('d1', 0, { weekdays: [OTHER_WEEKDAY], exercises: [DIPS] }),
          day('d2', 1, { weekdays: [TODAY_WEEKDAY], exercises: [BENCH] }),
        ]),
      );

      await openToday();

      expect(await screen.findByText('Día 2')).toBeOnTheScreen();
    });

    it('la tarjeta abre el entreno del día con sus ejercicios por orden', async () => {
      routine.activeRoutine.mockResolvedValue(todaysPlan());

      await openTodaysDay();

      expect(screen).toHavePathname('/client/workout/d1');
      expect(screen.getByText('Fuerza')).toBeOnTheScreen();
      expect(screen.getByText('Press banca')).toBeOnTheScreen();
      expect(screen.getByText('Fondos')).toBeOnTheScreen();
    });

    it('un día sin ejercicios no se abre: lo dice', async () => {
      routine.activeRoutine.mockResolvedValue(
        planOf([day('d1', 0, { name: 'Empuje', weekdays: [TODAY_WEEKDAY] })]),
      );

      await openToday();

      expect(
        await screen.findByText(
          'Hoy toca «Empuje» en tu rutina «Fuerza», pero todavía no tiene ejercicios.',
        ),
      ).toBeOnTheScreen();
      expect(screen.queryByRole('button', { name: /Abrir el entreno de hoy/ })).toBeNull();
    });
  });

  describe('con días de la semana pero ninguno es hoy', () => {
    const resting = () =>
      planOf([
        day('d1', 0, { name: 'Empuje', weekdays: [OTHER_WEEKDAY], exercises: [BENCH] }),
        day('d2', 1, { name: 'Tirón', weekdays: [OTHER_WEEKDAY], exercises: [DIPS, BENCH] }),
      ]);

    it('dice que hoy no toca y deja abrir cualquier otro día', async () => {
      routine.activeRoutine.mockResolvedValue(resting());

      await openToday();

      expect(
        await screen.findByText('Hoy no toca entrenar en tu rutina «Fuerza».'),
      ).toBeOnTheScreen();
      expect(screen.getByText('Otros días de tu rutina')).toBeOnTheScreen();
      expect(screen.getByRole('button', { name: 'Empuje, 1 ejercicio' })).toBeOnTheScreen();
      expect(screen.getByRole('button', { name: 'Tirón, 2 ejercicios' })).toBeOnTheScreen();
      expect(screen.queryByText('Tu entreno de hoy')).toBeNull();

      await fireEvent.press(screen.getByRole('button', { name: 'Tirón, 2 ejercicios' }));

      await screen.findByTestId('workout-day');
      expect(screen).toHavePathname('/client/workout/d2');
    });
  });

  describe('sin ningún día de la semana', () => {
    it('no rota por el calendario: enseña los días y la persona elige', async () => {
      routine.activeRoutine.mockResolvedValue(
        planOf([
          day('d1', 0, { name: 'Empuje', exercises: [BENCH] }),
          day('d2', 1, { exercises: [DIPS] }),
        ]),
      );

      await openToday();

      expect(await screen.findByText('Tu rutina «Fuerza»')).toBeOnTheScreen();
      expect(screen.getByText('Elige el día que vas a entrenar.')).toBeOnTheScreen();
      expect(screen.queryByText('Tu entreno de hoy')).toBeNull();
      expect(screen.getByRole('button', { name: 'Empuje, 1 ejercicio' })).toBeOnTheScreen();
      expect(screen.getByRole('button', { name: 'Día 2, 1 ejercicio' })).toBeOnTheScreen();

      await fireEvent.press(screen.getByRole('button', { name: 'Día 2, 1 ejercicio' }));

      await screen.findByTestId('workout-day');
      expect(screen).toHavePathname('/client/workout/d2');
      expect(screen.getByText('Fondos')).toBeOnTheScreen();
      expect(screen.queryByText('Press banca')).toBeNull();
    });
  });

  describe('si no se puede leer', () => {
    it('dice por qué y «Reintentar» lo vuelve a pedir', async () => {
      routine.activeRoutine
        .mockRejectedValueOnce(new AppError('unknown'))
        .mockResolvedValue(todaysPlan());

      await openToday();

      expect(await screen.findByRole('alert')).toHaveTextContent(UNKNOWN_TEXT);
      expect(screen.queryByText('Tu entreno de hoy')).toBeNull();

      await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));

      expect(await screen.findByText('Tu entreno de hoy')).toBeOnTheScreen();
      expect(screen.queryByRole('alert')).toBeNull();
      expect(routine.activeRoutine).toHaveBeenCalledTimes(2);
    });

    it('sin red y sin datos no se queda cargando: enseña el error de red y se recupera al volver', async () => {
      routine.activeRoutine.mockResolvedValue(todaysPlan());
      // «Hoy» es la primera pestaña: la red se pierde justo al leer el alta, antes de que la zona monte sus consultas.
      onboarding.readState.mockImplementation(() => {
        onlineManager.setOnline(false);
        return Promise.resolve({ completed: true, role: 'client' });
      });
      useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
      await renderApp('/client');

      // Tres avisos de red: el de la tarjeta del profesional, el de la dieta y el del entreno.
      expect(await screen.findAllByText(NETWORK_TEXT)).toHaveLength(3);
      expect(screen.queryByText('Cargando tu entreno…')).toBeNull();
      expect(routine.activeRoutine).not.toHaveBeenCalled();

      await act(async () => {
        onlineManager.setOnline(true);
      });

      expect(await screen.findByText('Tu entreno de hoy')).toBeOnTheScreen();
      expect(screen.queryByText(NETWORK_TEXT)).toBeNull();
    });
  });

  it('al volver a la pestaña vuelve a leer la rutina: lo que el profesional publicó entretanto aparece', async () => {
    await openToday();
    await waitFor(() => {
      expect(routine.activeRoutine).toHaveBeenCalledTimes(1);
    });
    expect(screen.queryByText('Tu entreno de hoy')).toBeNull();

    routine.activeRoutine.mockResolvedValue(todaysPlan());
    await leaveAndReturn();

    expect(await screen.findByText('Tu entreno de hoy')).toBeOnTheScreen();
    expect(routine.activeRoutine).toHaveBeenCalledTimes(2);
  });
});

describe('el entreno de un día (T5.3)', () => {
  it('enseña cada ejercicio con sus series, repeticiones, descanso, RPE y nota', async () => {
    routine.activeRoutine.mockResolvedValue(todaysPlan());

    await openTodaysDay();

    expect(screen.getByText('Press banca')).toBeOnTheScreen();
    expect(screen.getByText('4 series de 6–8 reps')).toBeOnTheScreen();
    expect(screen.getByText('Descanso 120 s')).toBeOnTheScreen();
    expect(screen.getByText('RPE 8,5')).toBeOnTheScreen();
    expect(screen.getByText('Pausa de un segundo en el pecho.')).toBeOnTheScreen();
    expect(screen.getByText('Fondos')).toBeOnTheScreen();
    expect(screen.getByText('3 series de 10 reps')).toBeOnTheScreen();
    // El segundo ejercicio no tiene descanso, RPE ni nota: no se pinta nada de eso.
    expect(screen.getAllByText(/^Descanso/)).toHaveLength(1);
    expect(screen.getAllByText(/^RPE/)).toHaveLength(1);
  });

  it('los ejercicios salen por el orden de la rutina y la tarjeta se lee entera con el lector de pantalla', async () => {
    routine.activeRoutine.mockResolvedValue(todaysPlan());

    await openTodaysDay();

    expect(
      screen.getByRole('button', {
        name: 'Press banca, 4 series de 6–8 reps, Descanso 120 s, RPE 8,5',
      }),
    ).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Fondos, 3 series de 10 reps' })).toBeOnTheScreen();
    const names = screen.getAllByRole('header').map((node) => node.props.children);
    expect(names).toEqual(expect.arrayContaining(['Press banca', 'Fondos']));
  });

  it('un día sin ejercicios lo dice', async () => {
    routine.activeRoutine.mockResolvedValue(
      planOf([day('d1', 0, { name: 'Empuje', weekdays: [OTHER_WEEKDAY] })]),
    );
    await openToday();
    await fireEvent.press(await screen.findByRole('button', { name: 'Empuje, 0 ejercicios' }));

    expect(await screen.findByText('Este día no tiene ejercicios todavía.')).toBeOnTheScreen();
  });

  it('un ejercicio abre su ficha', async () => {
    routine.activeRoutine.mockResolvedValue(todaysPlan());
    await openTodaysDay();

    await fireEvent.press(screen.getByTestId('workout-exercise-e2'));

    await screen.findByTestId('workout-exercise-detail');
    expect(screen).toHavePathname('/client/workout/exercise/e2');
  });

  it('si el día ya no está en la rutina lo dice y «Volver a Hoy» vuelve', async () => {
    routine.activeRoutine.mockResolvedValue(todaysPlan());
    await openToday();
    await screen.findByText('Tu entreno de hoy');

    await testRouter.navigate('/client/workout/d-viejo');

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Este día ya no está en tu rutina. Puede que tu profesional la haya cambiado.',
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Volver a Hoy' }));
    await waitFor(() => {
      expect(screen).toHavePathname('/client');
    });
  });

  it('sin rutina vigente tampoco hay día que enseñar', async () => {
    await openToday();
    await waitFor(() => {
      expect(routine.activeRoutine).toHaveBeenCalled();
    });

    await testRouter.navigate('/client/workout/d1');

    expect(
      await screen.findByText(
        'Este día ya no está en tu rutina. Puede que tu profesional la haya cambiado.',
      ),
    ).toBeOnTheScreen();
  });

  it('si la rutina no se puede leer, dice por qué y «Reintentar» enseña el día', async () => {
    routine.activeRoutine
      .mockRejectedValueOnce(new AppError('unknown'))
      .mockRejectedValueOnce(new AppError('unknown'))
      .mockResolvedValue(todaysPlan());
    await openToday();
    await screen.findByRole('alert');

    await testRouter.navigate('/client/workout/d1');
    await screen.findByRole('alert');
    expect(screen.getByRole('alert')).toHaveTextContent(UNKNOWN_TEXT);
    expect(screen.queryByText('Este día ya no está en tu rutina.')).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByTestId('workout-day')).toBeOnTheScreen();
    expect(screen.getByText('Press banca')).toBeOnTheScreen();
  });
});

describe('la ficha de un ejercicio (T5.3)', () => {
  async function openBenchDetail() {
    routine.activeRoutine.mockResolvedValue(todaysPlan());
    await openTodaysDay();
    await fireEvent.press(screen.getByTestId('workout-exercise-e1'));
    await screen.findByTestId('workout-exercise-detail');
  }

  it('enseña lo que toca hacer, la nota del profesional y lo que dice el catálogo', async () => {
    await openBenchDetail();

    expect(screen.getByText('En tu rutina')).toBeOnTheScreen();
    expect(screen.getByText('4 series de 6–8 reps')).toBeOnTheScreen();
    expect(screen.getByText('Descanso 120 s')).toBeOnTheScreen();
    expect(screen.getByText('RPE 8,5')).toBeOnTheScreen();
    expect(screen.getByText('Notas de tu profesional')).toBeOnTheScreen();
    expect(screen.getByText('Pausa de un segundo en el pecho.')).toBeOnTheScreen();
    expect(screen.getByText('Sobre el ejercicio')).toBeOnTheScreen();
    expect(screen.getByText('Grupo muscular: Pecho')).toBeOnTheScreen();
    expect(screen.getByText('Material: Barra')).toBeOnTheScreen();
    expect(screen.getByText('Cómo se hace')).toBeOnTheScreen();
    expect(screen.getByText('Baja la barra al pecho y empuja.')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Ver el vídeo' })).toBeOnTheScreen();
  });

  it('el vídeo se abre fuera de la app con su enlace', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    await openBenchDetail();

    await fireEvent.press(screen.getByRole('button', { name: 'Ver el vídeo' }));

    expect(open).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledWith(VIDEO_URL);
    expect(useToastStore.getState().toast).toBeNull();
  });

  it('si no se puede abrir el vídeo, avisa con el texto de su código', async () => {
    jest.spyOn(Linking, 'openURL').mockRejectedValue(new Error('sin navegador'));
    await openBenchDetail();

    await fireEvent.press(screen.getByRole('button', { name: 'Ver el vídeo' }));

    expect(await screen.findByText(UNKNOWN_TEXT)).toBeOnTheScreen();
  });

  it('sin ficha de catálogo (o sin nota) solo enseña lo de la rutina', async () => {
    routine.activeRoutine.mockResolvedValue(todaysPlan());
    await openTodaysDay();
    await fireEvent.press(screen.getByTestId('workout-exercise-e2'));
    await screen.findByTestId('workout-exercise-detail');

    expect(screen.getByText('3 series de 10 reps')).toBeOnTheScreen();
    expect(screen.queryByText('Notas de tu profesional')).toBeNull();
    expect(screen.queryByText('Sobre el ejercicio')).toBeNull();
    expect(screen.queryByText('Cómo se hace')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Ver el vídeo' })).toBeNull();
  });

  /** Abre la ficha de un ejercicio concreto (el único de un día que toca hoy). */
  async function openDetailOf(exercise: WorkoutExercise) {
    routine.activeRoutine.mockResolvedValue(
      planOf([day('d1', 0, { name: 'Empuje', weekdays: [TODAY_WEEKDAY], exercises: [exercise] })]),
    );
    await openToday();
    await fireEvent.press(
      await screen.findByRole('button', { name: 'Abrir el entreno de hoy: Empuje, 1 ejercicio' }),
    );
    await fireEvent.press(await screen.findByTestId('workout-exercise-e1'));
    await screen.findByTestId('workout-exercise-detail');
  }

  it('con la ficha a medias solo pinta lo que hay y no ofrece un vídeo que no existe', async () => {
    await openDetailOf({
      ...BENCH,
      notes: null,
      info: { muscleGroup: 'Espalda', equipment: null, instructions: null, videoUrl: null },
    });

    expect(screen.getByText('Sobre el ejercicio')).toBeOnTheScreen();
    expect(screen.getByText('Grupo muscular: Espalda')).toBeOnTheScreen();
    expect(screen.queryByText(/^Material:/)).toBeNull();
    expect(screen.queryByText('Cómo se hace')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Ver el vídeo' })).toBeNull();
  });

  it('con solo el material, no inventa el grupo muscular', async () => {
    await openDetailOf({
      ...BENCH,
      info: { muscleGroup: null, equipment: 'Barra', instructions: null, videoUrl: null },
    });

    expect(screen.getByText('Sobre el ejercicio')).toBeOnTheScreen();
    expect(screen.getByText('Material: Barra')).toBeOnTheScreen();
    expect(screen.queryByText(/^Grupo muscular:/)).toBeNull();
  });

  it('con solo instrucciones y vídeo, no pinta el cuadro «Sobre el ejercicio» vacío', async () => {
    await openDetailOf({
      ...BENCH,
      info: {
        muscleGroup: null,
        equipment: null,
        instructions: 'Mantén la espalda recta.',
        videoUrl: VIDEO_URL,
      },
    });

    expect(screen.getByText('Cómo se hace')).toBeOnTheScreen();
    expect(screen.getByText('Mantén la espalda recta.')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Ver el vídeo' })).toBeOnTheScreen();
    expect(screen.queryByText('Sobre el ejercicio')).toBeNull();
  });

  it('si la rutina no se puede leer, dice por qué y «Reintentar» enseña la ficha', async () => {
    routine.activeRoutine
      .mockRejectedValueOnce(new AppError('unknown'))
      .mockRejectedValueOnce(new AppError('unknown'))
      .mockResolvedValue(todaysPlan());
    await openToday();
    await screen.findByRole('alert');

    await testRouter.navigate('/client/workout/exercise/e1');
    await screen.findByRole('alert');
    expect(screen.getByRole('alert')).toHaveTextContent(UNKNOWN_TEXT);
    expect(screen.queryByText(/ya no está en tu rutina/)).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByTestId('workout-exercise-detail')).toBeOnTheScreen();
    expect(screen.getByText('4 series de 6–8 reps')).toBeOnTheScreen();
  });

  it('si el ejercicio ya no está en la rutina lo dice y «Volver a Hoy» vuelve', async () => {
    routine.activeRoutine.mockResolvedValue(todaysPlan());
    await openToday();
    await screen.findByText('Tu entreno de hoy');

    await testRouter.navigate('/client/workout/exercise/e-viejo');

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Este ejercicio ya no está en tu rutina. Puede que tu profesional la haya cambiado.',
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Volver a Hoy' }));
    await waitFor(() => {
      expect(screen).toHavePathname('/client');
    });
  });
});
