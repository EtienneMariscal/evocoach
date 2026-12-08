import { onlineManager } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { testRouter } from 'expo-router/testing-library';

import '@/core/i18n';
// Se cargan aquí las pantallas de `tracking` y de `workouts`: la primera prueba que llega a «Progreso» las transformaría con la caché de
// Jest fría (el CI siempre empieza así) y pasaría de los 5 s de una prueba. Al recoger el fichero no hay límite por prueba.
import '@/features/tracking';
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
import { todayRepository } from '@/features/today/data/today-repository';
import { bodyMeasurementsRepository } from '@/features/tracking/data/body-measurements-repository';
import { routineRepository } from '@/features/workouts/data/routine-repository';
import { workoutSessionsRepository } from '@/features/workouts/data/workout-sessions-repository';
import {
  WORKOUT_HISTORY_LIMIT,
  type WorkoutHistoryEntry,
} from '@/features/workouts/domain/history';
import type { WorkoutDay, WorkoutExercise, WorkoutPlan } from '@/features/workouts/domain/routine';
import type { WorkoutSession } from '@/features/workouts/domain/session';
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
jest.mock('@/features/tracking/data/body-measurements-repository', () => ({
  WEIGHT_HISTORY_LIMIT: 400,
  bodyMeasurementsRepository: {
    weightHistory: jest.fn(),
    saveWeight: jest.fn(),
    measurementHistory: jest.fn(),
    saveMeasurement: jest.fn(),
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
  },
}));

const onboarding = jest.mocked(onboardingRepository);
const links = jest.mocked(linksRepository);
const today = jest.mocked(todayRepository);
const tracking = jest.mocked(bodyMeasurementsRepository);
const routine = jest.mocked(routineRepository);
const sessions = jest.mocked(workoutSessionsRepository);

// El reloj fijo: el miércoles 9 de diciembre de 2026 a mediodía. Las pruebas no dependen del día en que se ejecutan.
const NOW = new Date(2026, 11, 9, 12, 0, 0);
const LOADING_TEXT = 'Cargando tus entrenos…';
const RETRY = 'Reintentar';
const GONE_TITLE = 'Día que ya no está en tu rutina';

const BENCH: WorkoutExercise = {
  id: 'e1',
  position: 0,
  name: 'Press banca',
  sets: 4,
  repsMin: 6,
  repsMax: 8,
  restSeconds: 120,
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

const PLAN: WorkoutPlan = {
  id: 'plan-1',
  name: 'Fuerza',
  startsOn: null,
  publishedOn: '2026-12-01',
  days: [
    day('d1', 0, { name: 'Empuje', exercises: [BENCH] }),
    // Sin nombre: la fila lo llama «Día 2», por su lugar en la rutina.
    day('d2', 1),
  ],
};

const entry = (id: string, overrides: Partial<WorkoutHistoryEntry> = {}): WorkoutHistoryEntry => ({
  id,
  planDayId: 'd1',
  localDate: '2026-12-08',
  startedAt: '2026-12-08T09:00:00.000Z',
  finishedAt: '2026-12-08T09:45:00.000Z',
  setCount: 12,
  ...overrides,
});

/** El entreno más reciente, el del miércoles 9: 1 h 30 min, 1 serie. */
const NEWEST = entry('h-new', {
  planDayId: 'd2',
  localDate: '2026-12-09',
  startedAt: '2026-12-09T08:00:00.000Z',
  finishedAt: '2026-12-09T09:30:00.000Z',
  setCount: 1,
});
const MIDDLE = entry('h-mid');
const OLDEST = entry('h-old', { planDayId: 'gone-day', localDate: '2026-12-01', setCount: 8 });

const COMPLETED_SESSION: WorkoutSession = {
  id: 'h-mid',
  planDayId: 'd1',
  localDate: '2026-12-08',
  status: 'completed',
  startedAt: '2026-12-08T09:00:00.000Z',
  finishedAt: '2026-12-08T09:45:00.000Z',
  sets: [{ id: 's1', routineExerciseId: 'e1', setIndex: 1, reps: 8, weightKg: 60, rpe: null }],
};

/** «Progreso» (la pestaña) desde «Hoy», como lo vería un cliente con el alta completa. */
async function openProgress() {
  useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
  onboarding.readState.mockResolvedValue({ completed: true, role: 'client' });
  await renderApp('/client');
  await waitFor(() => {
    expect(screen).toHavePathname('/client');
  });
  await testRouter.navigate('/client/progress');
  await waitFor(() => {
    expect(screen).toHavePathname('/client/progress');
  });
}

/** La sección «Entrenos» de «Progreso», con la rutina vigente y el historial del servidor ya preparados. */
async function openHistory() {
  await openProgress();
  await fireEvent.press(await screen.findByTestId('progress-section-workouts'));
}

const row = (id: string) => screen.getByTestId(`workout-history-row-${id}`);

beforeEach(() => {
  jest.useFakeTimers({ now: NOW });
  mockNativeSettings();
  onboarding.readState.mockReset();
  links.myProfessional.mockReset().mockResolvedValue(null);
  today.activeDiet.mockReset().mockResolvedValue(null);
  tracking.weightHistory.mockReset().mockResolvedValue([]);
  tracking.measurementHistory.mockReset().mockResolvedValue([]);
  routine.activeRoutine.mockReset().mockResolvedValue(PLAN);
  sessions.read.mockReset().mockResolvedValue(COMPLETED_SESSION);
  sessions.openFor.mockReset().mockResolvedValue(null);
  sessions.recentCompleted.mockReset().mockResolvedValue([]);
  sessions.history.mockReset().mockResolvedValue([NEWEST, MIDDLE, OLDEST]);
  useSessionStore.setState(LOADING_SESSION);
  useRecoveryStore.setState({ pending: false });
  useToastStore.setState({ toast: null });
});

afterEach(() => {
  jest.restoreAllMocks();
  onlineManager.setOnline(true);
});

describe('el selector de Progreso (T5.8)', () => {
  it('ofrece peso, medidas y entrenos, y abre con el peso', async () => {
    await openProgress();

    expect(await screen.findByTestId('weight-add')).toBeOnTheScreen();
    expect(screen.getByTestId('progress-section-weight')).toHaveAccessibleName(
      'Peso, seleccionado',
    );
    expect(screen.getByTestId('progress-section-measurements')).toHaveAccessibleName('Medidas');
    expect(screen.getByTestId('progress-section-workouts')).toHaveAccessibleName('Entrenos');
    // Hasta que se pide la sección, no se lee ningún entreno.
    expect(sessions.history).not.toHaveBeenCalled();
  });

  it('«Entrenos» queda seleccionado y las otras no; se puede volver al peso', async () => {
    await openHistory();

    expect(await screen.findByTestId('workout-history-list')).toBeOnTheScreen();
    expect(screen.getByTestId('progress-section-workouts')).toHaveAccessibleName(
      'Entrenos, seleccionado',
    );
    expect(screen.getByTestId('progress-section-weight')).toHaveAccessibleName('Peso');
    expect(screen.queryByTestId('weight-add')).toBeNull();

    await fireEvent.press(screen.getByTestId('progress-section-weight'));

    expect(await screen.findByTestId('weight-add')).toBeOnTheScreen();
    expect(screen.queryByTestId('workout-history-list')).toBeNull();
  });

  it('los botones pasan a la línea siguiente cuando no caben (fuente grande)', async () => {
    await openProgress();

    expect(await screen.findByTestId('progress-switcher')).toHaveStyle({ flexWrap: 'wrap' });
  });

  it('la sección elegida se conserva al cambiar de pestaña y volver', async () => {
    await openHistory();
    await screen.findByTestId('workout-history-list');

    await testRouter.navigate('/client/check-in');
    await waitFor(() => {
      expect(screen).toHavePathname('/client/check-in');
    });
    await testRouter.navigate('/client/progress');

    expect(await screen.findByTestId('workout-history-list')).toBeOnTheScreen();
    expect(screen.getByTestId('progress-section-workouts')).toHaveAccessibleName(
      'Entrenos, seleccionado',
    );
  });
});

describe('el historial de entrenos (T5.8)', () => {
  it('lee los entrenos de la cuenta y enseña uno por fila, del más reciente al más antiguo', async () => {
    // El servidor los devuelve desordenados: la lista no depende de ello.
    sessions.history.mockResolvedValue([OLDEST, NEWEST, MIDDLE]);

    await openHistory();

    await screen.findByTestId('workout-history-row-h-new');
    expect(sessions.history).toHaveBeenCalledWith('cli-1');
    const order = screen
      .getAllByTestId(/^workout-history-row-/)
      .map((item) => item.props.testID as string);
    expect(order).toEqual([
      'workout-history-row-h-new',
      'workout-history-row-h-mid',
      'workout-history-row-h-old',
    ]);
  });

  it('cada fila dice el día de la rutina, cuándo fue, cuánto duró y cuántas series hizo', async () => {
    await openHistory();
    await screen.findByTestId('workout-history-row-h-mid');

    expect(row('h-mid')).toHaveAccessibleName(
      'Empuje, 8 de diciembre de 2026 · 45 minutos · 12 series',
    );
    // Sin nombre, «Día N» por su lugar en la rutina; 1 h 30 min y «1 serie» en singular.
    expect(row('h-new')).toHaveAccessibleName(
      'Día 2, 9 de diciembre de 2026 · 1 h 30 min · 1 serie',
    );
  });

  it('una duración que no se puede calcular no se inventa: la fila solo lleva el día y las series', async () => {
    sessions.history.mockResolvedValue([entry('h-mid', { startedAt: null })]);

    await openHistory();

    expect(await screen.findByTestId('workout-history-row-h-mid')).toHaveAccessibleName(
      'Empuje, 8 de diciembre de 2026 · 12 series',
    );
  });

  it('cuenta los entrenos terminados', async () => {
    await openHistory();

    expect(await screen.findByTestId('workout-history-count')).toHaveTextContent(
      '3 entrenos terminados',
    );
  });

  it('con un solo entreno lo dice en singular', async () => {
    sessions.history.mockResolvedValue([MIDDLE]);

    await openHistory();

    expect(await screen.findByTestId('workout-history-count')).toHaveTextContent(
      '1 entreno terminado',
    );
  });

  it('al llegar al tope de lectura avisa de que se enseñan solo los más recientes', async () => {
    sessions.history.mockResolvedValue(
      Array.from({ length: WORKOUT_HISTORY_LIMIT }, (_value, index) =>
        entry(`h-${String(index)}`, { localDate: '2026-12-08' }),
      ),
    );

    await openHistory();

    expect(await screen.findByTestId('workout-history-count')).toHaveTextContent(
      'Se enseñan los 100 entrenos más recientes.',
    );
  });

  it('sin ningún entreno terminado lo dice', async () => {
    sessions.history.mockResolvedValue([]);

    await openHistory();

    expect(await screen.findByTestId('workout-history-empty')).toBeOnTheScreen();
    expect(screen.getByText('Aún no has terminado ningún entreno')).toBeOnTheScreen();
    expect(screen.queryByTestId('workout-history-count')).toBeNull();
  });

  it('mientras lee dice que carga, con su propio texto', async () => {
    sessions.history.mockReturnValue(new Promise(() => undefined));

    await openHistory();

    expect(await screen.findByText(LOADING_TEXT)).toBeOnTheScreen();
    expect(screen.queryByTestId('workout-history-empty')).toBeNull();
  });

  describe('al abrir un entreno', () => {
    it('una fila abre el resumen de ese entreno', async () => {
      await openHistory();

      await fireEvent.press(await screen.findByTestId('workout-history-row-h-mid'));

      expect(await screen.findByTestId('workout-summary')).toBeOnTheScreen();
      expect(screen).toHavePathname('/client/workout/session/h-mid');
      expect(sessions.read).toHaveBeenCalledWith('cli-1', 'h-mid');
      expect(screen.getByTestId('summary-sets')).toHaveAccessibleName('Series: 1');
    });

    it('la fila avisa de que abre el resumen', async () => {
      await openHistory();
      await screen.findByTestId('workout-history-row-h-mid');

      expect(screen.getByRole('button', { name: /^Empuje, / })).toHaveProp(
        'accessibilityHint',
        'Abre el resumen del entreno',
      );
    });

    it('al volver, sigue en «Entrenos»', async () => {
      await openHistory();
      await fireEvent.press(await screen.findByTestId('workout-history-row-h-mid'));
      await screen.findByTestId('workout-summary');

      await testRouter.back();
      await waitFor(() => {
        expect(screen).toHavePathname('/client/progress');
      });

      expect(await screen.findByTestId('workout-history-list')).toBeOnTheScreen();
      expect(screen.getByTestId('progress-section-workouts')).toHaveAccessibleName(
        'Entrenos, seleccionado',
      );
    });
  });

  describe('un entreno de un día que la rutina vigente ya no tiene', () => {
    it('la fila lo dice y no se puede abrir (no habría con qué pintar su resumen)', async () => {
      await openHistory();
      await screen.findByTestId('workout-history-row-h-old');

      expect(within(row('h-old')).getByText(GONE_TITLE)).toBeOnTheScreen();
      expect(screen.queryByRole('button', { name: new RegExp(`^${GONE_TITLE}`) })).toBeNull();
      await fireEvent.press(row('h-old'));
      expect(screen).toHavePathname('/client/progress');
      expect(sessions.read).not.toHaveBeenCalled();
    });

    it('sigue diciendo su fecha, cuánto duró y cuántas series hizo', async () => {
      await openHistory();
      await screen.findByTestId('workout-history-row-h-old');

      expect(
        within(row('h-old')).getByText('1 de diciembre de 2026 · 45 minutos · 8 series'),
      ).toBeOnTheScreen();
    });

    it('sin rutina vigente ninguna fila se puede abrir', async () => {
      routine.activeRoutine.mockResolvedValue(null);

      await openHistory();

      await waitFor(() => {
        expect(screen.getAllByText(GONE_TITLE)).toHaveLength(3);
      });
      expect(screen.queryByRole('button', { name: /diciembre de 2026/ })).toBeNull();
    });

    it('mientras no se sabe cuál es la rutina se deja abrir y se llama «Entreno»', async () => {
      routine.activeRoutine.mockReturnValue(new Promise(() => undefined));

      await openHistory();

      await screen.findByTestId('workout-history-row-h-mid');
      expect(within(row('h-mid')).getByText('Entreno')).toBeOnTheScreen();
      expect(screen.queryByText(GONE_TITLE)).toBeNull();
      await fireEvent.press(row('h-mid'));
      expect(screen).toHavePathname('/client/workout/session/h-mid');
    });
  });

  it('las filas se ponen al día cuando la rutina llega después que el historial', async () => {
    let release: (value: WorkoutPlan) => void = () => undefined;
    routine.activeRoutine.mockReturnValue(
      new Promise<WorkoutPlan>((resolve) => {
        release = resolve;
      }),
    );

    await openHistory();
    await screen.findByTestId('workout-history-row-h-mid');
    expect(within(row('h-mid')).getByText('Entreno')).toBeOnTheScreen();

    await act(async () => {
      release(PLAN);
    });

    expect(await within(row('h-mid')).findByText('Empuje')).toBeOnTheScreen();
    expect(within(row('h-old')).getByText(GONE_TITLE)).toBeOnTheScreen();
  });

  it('«tirar para refrescar» vuelve a leer el historial', async () => {
    sessions.history.mockResolvedValue([MIDDLE]);
    await openHistory();
    await screen.findByTestId('workout-history-row-h-mid');
    expect(screen.queryByTestId('workout-history-row-h-new')).toBeNull();
    const reads = sessions.history.mock.calls.length;
    sessions.history.mockResolvedValue([NEWEST, MIDDLE]);

    // El RefreshControl de la lista (RNTL lo expone en `refreshControl`).
    const { refreshControl } = screen.getByTestId('workout-history-list').props;
    // En reposo no hay indicador de refresco.
    expect(refreshControl.props.refreshing).toBe(false);
    await act(async () => {
      refreshControl.props.onRefresh();
    });

    await waitFor(() => {
      expect(sessions.history.mock.calls.length).toBeGreaterThan(reads);
    });
    expect(await screen.findByTestId('workout-history-row-h-new')).toBeOnTheScreen();
  });

  describe('cuando falla', () => {
    it('dice el fallo con el texto de su código y «Reintentar» lo vuelve a pedir', async () => {
      sessions.history.mockRejectedValueOnce(new AppError('forbidden'));

      await openHistory();

      expect(await screen.findByText(errorsTexts.forbidden)).toBeOnTheScreen();
      expect(screen.getByRole('alert', { name: errorsTexts.forbidden })).toBeOnTheScreen();
      expect(screen.queryByTestId('workout-history-empty')).toBeNull();
      // Sin historial leído el fallo se ve en la propia pantalla: no hace falta, ni se repite, un aviso.
      expect(screen.queryByTestId('toast')).toBeNull();
      await fireEvent.press(screen.getByRole('button', { name: RETRY }));

      expect(await screen.findByTestId('workout-history-row-h-mid')).toBeOnTheScreen();
      expect(sessions.history).toHaveBeenCalledTimes(2);
    });

    it('sin red lo dice como «sin conexión», nunca como «cargando»', async () => {
      await openProgress();
      await screen.findByTestId('weight-add');
      onlineManager.setOnline(false);
      sessions.history.mockRejectedValue(new AppError('network'));

      await fireEvent.press(screen.getByTestId('progress-section-workouts'));

      expect(await screen.findByText(errorsTexts.network)).toBeOnTheScreen();
      expect(screen.queryByText(LOADING_TEXT)).toBeNull();
      expect(screen.getByRole('button', { name: RETRY })).toBeOnTheScreen();
    });

    it('un refresco que falla con la lista ya leída la deja y avisa', async () => {
      await openHistory();
      await screen.findByTestId('workout-history-row-h-mid');
      sessions.history.mockRejectedValueOnce(new AppError('server'));

      await testRouter.navigate('/client/check-in');
      await waitFor(() => {
        expect(screen).toHavePathname('/client/check-in');
      });
      await testRouter.navigate('/client/progress');

      expect(await screen.findByText(errorsTexts.server)).toBeOnTheScreen();
      expect(screen.getByTestId('workout-history-row-h-mid')).toBeOnTheScreen();
      // El aviso deja reintentar: «Reintentar» vuelve a leer y la lista sigue ahí.
      const reads = sessions.history.mock.calls.length;
      await fireEvent.press(
        within(screen.getByTestId('toast')).getByRole('button', { name: RETRY }),
      );
      await waitFor(() => {
        expect(sessions.history.mock.calls.length).toBeGreaterThan(reads);
      });
      expect(screen.getByTestId('workout-history-row-h-mid')).toBeOnTheScreen();
    });
  });

  it('vuelve a leer el historial al recuperar el foco', async () => {
    sessions.history.mockResolvedValue([MIDDLE]);
    await openHistory();
    await screen.findByTestId('workout-history-row-h-mid');
    const reads = sessions.history.mock.calls.length;
    sessions.history.mockResolvedValue([NEWEST, MIDDLE]);

    await testRouter.navigate('/client/check-in');
    await waitFor(() => {
      expect(screen).toHavePathname('/client/check-in');
    });
    await testRouter.navigate('/client/progress');

    await waitFor(() => {
      expect(sessions.history.mock.calls.length).toBeGreaterThan(reads);
    });
    expect(await screen.findByTestId('workout-history-row-h-new')).toBeOnTheScreen();
  });
});
