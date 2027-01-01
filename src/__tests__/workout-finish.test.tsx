import { onlineManager } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { testRouter } from 'expo-router/testing-library';
import { Alert } from 'react-native';

import '@/core/i18n';
import { hasPendingSyncWrites } from '@/core/offline';
import type * as OfflineModule from '@/core/offline';
// Se cargan aquí las pantallas del entreno: la primera prueba que llega a ellas las transformaría con la caché de Jest fría (el CI
// siempre empieza así) y pasaría de los 5 s de una prueba. Al recoger el fichero no hay límite por prueba.
import '@/features/workouts';
import { AppError } from '@/core/errors';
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
import type { PastSet, PastWorkout } from '@/features/workouts/domain/last-time';
import type { WorkoutDay, WorkoutExercise, WorkoutPlan } from '@/features/workouts/domain/routine';
import { withSet, type SetLog, type WorkoutSession } from '@/features/workouts/domain/session';
import { renderApp } from '@/testing/render-app';
import { mockNativeSettings } from '@/ui/test-utils';

// De la cola solo se usa saber si queda algo por enviar (las escrituras de estas pruebas van a un «servidor» falso).
jest.mock('@/core/offline', () => ({
  ...jest.requireActual<typeof OfflineModule>('@/core/offline'),
  hasPendingSyncWrites: jest.fn(),
}));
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
  },
}));

// Ids distintos y predecibles: con el reloj parado el generador real daría el mismo id dos veces.
jest.mock('@/core/utils/uuid', () => ({ uuidv7: jest.fn() }));

const pendingWrites = jest.mocked(hasPendingSyncWrites);
const onboarding = jest.mocked(onboardingRepository);
const links = jest.mocked(linksRepository);
const today = jest.mocked(todayRepository);
const routine = jest.mocked(routineRepository);
const sessions = jest.mocked(workoutSessionsRepository);
const { uuidv7 } = jest.requireMock<{ uuidv7: jest.Mock }>('@/core/utils/uuid');

const LINKED = {
  linkId: 'link-1',
  startedAt: '2026-12-01T10:00:00Z',
  fullName: 'Ana Pérez',
  businessName: 'Entrenos Ana',
};

// Terminar y descartar van a la cola del dispositivo: lo que puede fallar es guardar allí, no la red.
const LOCAL_TEXT = 'No se ha podido guardar en este dispositivo. Inténtalo de nuevo.';

// Un reloj fijo (miércoles 9 de diciembre de 2026): el día en que se empieza no depende del día en que se ejecutan las pruebas.
const NOW = new Date(2026, 11, 9, 12, 0, 0);
const TODAY = '2026-12-09';
const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;
// Empezó 45 minutos antes de «ahora»: así la duración no depende de la zona horaria de quien ejecuta las pruebas.
const STARTED_AT = new Date(NOW.getTime() - 45 * MINUTE_MS).toISOString();

const BENCH: WorkoutExercise = {
  id: 'e1',
  position: 0,
  name: 'Press banca',
  sets: 4,
  repsMin: 6,
  repsMax: 8,
  restSeconds: 120,
  targetRpe: 8.5,
  notes: null,
  info: null,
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

const PLAN: WorkoutPlan = {
  id: 'plan-1',
  name: 'Fuerza',
  startsOn: null,
  publishedOn: '2026-12-01',
  days: [
    day('d1', 0, { name: 'Empuje', exercises: [BENCH, DIPS] }),
    day('d2', 1, { name: 'Tirón', exercises: [] }),
  ],
};

type ServerLog = Omit<WorkoutSession, 'sets'>;

/** El «servidor» de las pruebas: el entreno, sus series y los entrenos terminados de antes. */
let log: ServerLog | null;
let serverSets: readonly SetLog[];
let history: readonly PastWorkout[];

function setUpServer(
  initial: {
    log?: ServerLog | null;
    sets?: readonly SetLog[];
    history?: readonly PastWorkout[];
  } = {},
) {
  log = initial.log ?? null;
  serverSets = initial.sets ?? [];
  history = initial.history ?? [];
  sessions.start.mockImplementation((input) => {
    log = {
      id: input.id,
      planDayId: input.planDayId,
      localDate: input.localDate,
      status: 'in_progress',
      startedAt: input.startedAt,
      finishedAt: null,
    };
    return Promise.resolve();
  });
  sessions.read.mockImplementation((_user, logId) =>
    Promise.resolve(log === null || log.id !== logId ? null : { ...log, sets: serverSets }),
  );
  sessions.openFor.mockImplementation((_user, planDayId, localDate) =>
    Promise.resolve(
      log !== null &&
        log.status === 'in_progress' &&
        log.planDayId === planDayId &&
        log.localDate === localDate
        ? log.id
        : null,
    ),
  );
  sessions.saveSet.mockImplementation((input) => {
    serverSets = withSet(serverSets, {
      id: input.id,
      routineExerciseId: input.routineExerciseId,
      setIndex: input.setIndex,
      reps: input.reps,
      weightKg: input.weightKg,
      rpe: input.rpe,
    });
    return Promise.resolve();
  });
  sessions.removeSet.mockImplementation((input) => {
    // La cola borra por la clave natural (entreno, ejercicio y número), no por el id de la serie.
    serverSets = serverSets.filter(
      (saved) =>
        !(saved.routineExerciseId === input.routineExerciseId && saved.setIndex === input.setIndex),
    );
    return Promise.resolve();
  });
  sessions.finish.mockImplementation((input) => {
    if (log !== null && log.id === input.id) {
      log = { ...log, status: 'completed', finishedAt: input.finishedAt };
    }
    return Promise.resolve();
  });
  sessions.discard.mockImplementation((input) => {
    if (log !== null && log.id === input.id && log.status === 'in_progress') {
      log = null;
      serverSets = [];
    }
    return Promise.resolve();
  });
  sessions.recentCompleted.mockImplementation(() => Promise.resolve(history));
}

const OPEN_LOG: ServerLog = {
  id: 'log-1',
  planDayId: 'd1',
  localDate: TODAY,
  status: 'in_progress',
  startedAt: STARTED_AT,
  finishedAt: null,
};

const set = (overrides: Partial<SetLog> = {}): SetLog => ({
  id: 's1',
  routineExerciseId: 'e1',
  setIndex: 1,
  reps: 8,
  weightKg: null,
  rpe: null,
  ...overrides,
});

/** Un entreno con tres series: dos con 60 kg en el press (8 y 7, la primera con RPE) y una de fondos sin carga (12). */
const THREE_SETS: readonly SetLog[] = [
  set({ id: 's1', setIndex: 1, reps: 8, weightKg: 60, rpe: 8.5 }),
  set({ id: 's2', setIndex: 2, reps: 7, weightKg: 60 }),
  set({ id: 's3', routineExerciseId: 'e2', setIndex: 1, reps: 12, weightKg: null }),
];

const pastSet = (
  routineExerciseId: string,
  setIndex: number,
  reps: number,
  weightKg: number | null,
): PastSet => ({ routineExerciseId, setIndex, reps, weightKg });

const past = (id: string, localDate: string, sets: readonly PastSet[]): PastWorkout => ({
  id,
  localDate,
  sets,
});

/** Abre «Hoy» como lo vería un cliente con el alta completa, y entra en el día «Empuje». */
async function openDay() {
  useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
  onboarding.readState.mockResolvedValue({ completed: true, role: 'client' });
  await renderApp('/client');
  await fireEvent.press(await screen.findByRole('button', { name: 'Empuje, 2 ejercicios' }));
  await screen.findByTestId('workout-day');
}

/** Pasa al ejercicio siguiente (se ve uno cada vez, ADR 0110). */
async function nextExercise() {
  await fireEvent.press(screen.getByTestId('session-next-exercise'));
}

/** Entra en la sesión de un entreno que ya estaba en curso (desde «Continuar entreno»). */
async function continueSession() {
  await openDay();
  await fireEvent.press(await screen.findByRole('button', { name: 'Continuar entreno' }));
  await screen.findByTestId('workout-session');
}

/** Abre «Hoy» y va directo a la sesión del entreno `log-1`, sea cual sea su estado. */
async function openLogDirectly() {
  await openDay();
  await testRouter.navigate('/client/workout/session/log-1');
}

const spyOnAlert = () => jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);

/** Pulsa un botón de la última hoja de confirmación, por su texto. */
async function pressAlertButton(alert: ReturnType<typeof spyOnAlert>, text: string) {
  const buttons = alert.mock.calls.at(-1)?.[2] ?? [];
  await act(async () => {
    buttons.find((button) => button.text === text)?.onPress?.();
  });
}

const finishButton = () => screen.getByTestId('finish-workout-button');
const discardButton = () => screen.getByTestId('discard-workout-button');

/** La PRÓXIMA escritura que usa `mock` no termina hasta llamar a lo que devuelve (y entonces hace lo de siempre). */
type HoldableWrite<Input> = {
  getMockImplementation: () => ((input: Input) => Promise<void>) | undefined;
  mockImplementationOnce: (implementation: (input: Input) => Promise<void>) => unknown;
};

function holdNext<Input>(mock: HoldableWrite<Input>) {
  const normal = mock.getMockImplementation();
  let release: () => void = () => undefined;
  mock.mockImplementationOnce(
    (input) =>
      new Promise<void>((done) => {
        release = () => {
          void normal?.(input);
          done();
        };
      }),
  );
  return () => {
    release();
  };
}

beforeEach(() => {
  jest.useFakeTimers({ now: NOW });
  mockNativeSettings();
  onboarding.readState.mockReset();
  links.myProfessional.mockReset().mockResolvedValue(LINKED);
  today.activeDiet.mockReset().mockResolvedValue(null);
  routine.activeRoutine.mockReset().mockResolvedValue(PLAN);
  sessions.read.mockReset();
  sessions.openFor.mockReset();
  sessions.start.mockReset();
  sessions.saveSet.mockReset();
  sessions.removeSet.mockReset();
  sessions.finish.mockReset();
  sessions.discard.mockReset();
  sessions.recentCompleted.mockReset();
  pendingWrites.mockReset().mockResolvedValue(false);
  setUpServer();
  let uuidCounter = 0;
  uuidv7.mockReset().mockImplementation(() => `uuid-${(uuidCounter += 1)}`);
  useSessionStore.setState(LOADING_SESSION);
  useRecoveryStore.setState({ pending: false });
  useToastStore.setState({ toast: null });
});

afterEach(() => {
  jest.restoreAllMocks();
  onlineManager.setOnline(true);
});

describe('terminar el entreno (T5.5)', () => {
  it('sin ninguna serie registrada no deja terminar y lo dice', async () => {
    setUpServer({ log: OPEN_LOG });
    const alert = spyOnAlert();
    await continueSession();

    expect(screen.getByTestId('finish-workout-needs-sets')).toHaveTextContent(
      'Registra al menos una serie para poder terminar el entreno.',
    );
    expect(finishButton()).toBeDisabled();
    await fireEvent.press(finishButton());
    expect(alert).not.toHaveBeenCalled();
    expect(sessions.finish).not.toHaveBeenCalled();
  });

  it('con series registradas no avisa de nada y deja terminar', async () => {
    setUpServer({ log: OPEN_LOG, sets: THREE_SETS });
    await continueSession();

    expect(screen.queryByTestId('finish-workout-needs-sets')).toBeNull();
    expect(finishButton()).toBeEnabled();
  });

  it('pide confirmación antes de terminar y cancelar no escribe nada', async () => {
    setUpServer({ log: OPEN_LOG, sets: THREE_SETS });
    const alert = spyOnAlert();
    await continueSession();

    await fireEvent.press(screen.getByRole('button', { name: 'Terminar entreno' }));

    expect(alert).toHaveBeenCalledTimes(1);
    expect(alert.mock.calls[0]?.[0]).toBe('¿Terminar el entreno?');
    expect(alert.mock.calls[0]?.[1]).toBe(
      'Se guardará con la hora de ahora y ya no podrás cambiar sus series. Las series que hayas escrito sin guardar no se incluirán.',
    );
    const buttons = alert.mock.calls[0]?.[2] ?? [];
    expect(buttons.map((button) => button.text)).toEqual(['Cancelar', 'Terminar']);
    expect(buttons[0]?.style).toBe('cancel');
    expect(buttons[1]?.style).toBeUndefined();
    expect(sessions.finish).not.toHaveBeenCalled();
    expect(screen.getByTestId('workout-session')).toBeOnTheScreen();
  });

  it('al confirmar manda el entreno, la cuenta y la hora de ahora, y enseña el resumen', async () => {
    setUpServer({ log: OPEN_LOG, sets: THREE_SETS });
    const alert = spyOnAlert();
    await continueSession();
    await fireEvent.press(finishButton());

    await pressAlertButton(alert, 'Terminar');

    expect(await screen.findByTestId('workout-summary')).toBeOnTheScreen();
    expect(sessions.finish).toHaveBeenCalledTimes(1);
    const sent = sessions.finish.mock.calls[0]?.[0];
    // La cola manda el estado COMPLETO del entreno: su día de la rutina, su fecha y su inicio van también.
    expect(sent).toMatchObject({
      id: 'log-1',
      clientId: 'cli-1',
      planDayId: 'd1',
      localDate: TODAY,
      startedAt: STARTED_AT,
    });
    const finishedAt = Date.parse(sent?.finishedAt ?? '');
    expect(finishedAt).toBeGreaterThanOrEqual(NOW.getTime());
    expect(finishedAt - NOW.getTime()).toBeLessThan(10_000);
    const stamp = sent?.clientUpdatedAt ?? '';
    expect(new Date(stamp).toISOString()).toBe(stamp);
    // Ya no son las filas de series del entreno en curso.
    expect(screen.queryByTestId('workout-session')).toBeNull();
    expect(screen.queryByTestId('set-save-e1-1')).toBeNull();
    expect(screen.queryByTestId('finish-workout')).toBeNull();
  });

  it('un entreno de una hora de inicio muy antigua se termina con la duración máxima (24 h)', async () => {
    const started = new Date(NOW.getTime() - 30 * DAY_MS).toISOString();
    setUpServer({ log: { ...OPEN_LOG, startedAt: started }, sets: THREE_SETS });
    const alert = spyOnAlert();
    await continueSession();
    await fireEvent.press(finishButton());

    await pressAlertButton(alert, 'Terminar');

    await screen.findByTestId('workout-summary');
    expect(Date.parse(sessions.finish.mock.calls[0]?.[0].finishedAt ?? '')).toBe(
      Date.parse(started) + DAY_MS,
    );
  });

  it('mientras termina, los dos botones esperan', async () => {
    setUpServer({ log: OPEN_LOG, sets: THREE_SETS });
    const alert = spyOnAlert();
    const release = holdNext(sessions.finish);
    await continueSession();
    await fireEvent.press(finishButton());

    await pressAlertButton(alert, 'Terminar');

    await waitFor(() => {
      expect(finishButton()).toBeDisabled();
    });
    expect(discardButton()).toBeDisabled();
    await act(async () => {
      release();
    });
    expect(await screen.findByTestId('workout-summary')).toBeOnTheScreen();
  });

  it('con una serie guardándose, terminar y descartar esperan hasta que acabe', async () => {
    setUpServer({ log: OPEN_LOG, sets: [set()] });
    const release = holdNext(sessions.saveSet);
    await continueSession();
    await fireEvent.changeText(screen.getByTestId('set-reps-e1-1'), '10');

    await fireEvent.press(screen.getByTestId('set-save-e1-1'));

    await waitFor(() => {
      expect(finishButton()).toBeDisabled();
    });
    expect(discardButton()).toBeDisabled();
    await act(async () => {
      release();
    });
    await waitFor(() => {
      expect(finishButton()).toBeEnabled();
    });
    expect(discardButton()).toBeEnabled();
  });

  it('si terminar falla, avisa con el texto del error, el entreno sigue en curso y «Reintentar» lo termina', async () => {
    setUpServer({ log: OPEN_LOG, sets: THREE_SETS });
    sessions.finish.mockRejectedValueOnce(new AppError('local_storage'));
    const alert = spyOnAlert();
    await continueSession();
    await fireEvent.press(finishButton());

    await pressAlertButton(alert, 'Terminar');

    const toast = await screen.findByTestId('toast');
    expect(within(toast).getByText(LOCAL_TEXT)).toBeOnTheScreen();
    expect(screen.getByTestId('workout-session')).toBeOnTheScreen();
    expect(screen.queryByTestId('workout-summary')).toBeNull();

    await fireEvent.press(within(toast).getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByTestId('workout-summary')).toBeOnTheScreen();
    expect(sessions.finish).toHaveBeenCalledTimes(2);
    // No se vuelve a pedir confirmación en el reintento.
    expect(alert).toHaveBeenCalledTimes(1);
  });

  it('al terminar, «Hoy» deja de ofrecer «Continuar entreno» para ese día', async () => {
    setUpServer({ log: OPEN_LOG, sets: THREE_SETS });
    const alert = spyOnAlert();
    await continueSession();
    await fireEvent.press(finishButton());
    await pressAlertButton(alert, 'Terminar');
    await screen.findByTestId('workout-summary');

    await testRouter.back('/client/workout/d1');

    expect(await screen.findByRole('button', { name: 'Empezar entreno' })).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Continuar entreno' })).toBeNull();
  });

  it('con el envío pendiente (el servidor aún tiene el entreno en curso) el resumen se mantiene y «Hoy» no ofrece continuar', async () => {
    pendingWrites.mockResolvedValue(true);
    setUpServer({ log: OPEN_LOG, sets: THREE_SETS });
    // El «servidor» no se entera de que se ha terminado: la cola lo enviará después.
    sessions.finish.mockResolvedValue(undefined);
    const alert = spyOnAlert();
    await continueSession();
    await fireEvent.press(finishButton());

    await pressAlertButton(alert, 'Terminar');

    expect(await screen.findByTestId('workout-summary')).toBeOnTheScreen();
    await testRouter.back('/client/workout/d1');
    expect(await screen.findByRole('button', { name: 'Empezar entreno' })).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Continuar entreno' })).toBeNull();
  });
});

describe('el resumen del entreno (T5.5)', () => {
  const DONE_LOG: ServerLog = { ...OPEN_LOG, status: 'completed', finishedAt: NOW.toISOString() };

  it('un entreno ya terminado abre su resumen, de solo lectura', async () => {
    setUpServer({ log: DONE_LOG, sets: THREE_SETS });

    await openLogDirectly();

    expect(await screen.findByTestId('workout-summary')).toBeOnTheScreen();
    expect(screen.getByTestId('summary-title')).toHaveTextContent('Entreno terminado');
    expect(screen.queryByTestId('workout-session')).toBeNull();
    expect(screen.queryByTestId('finish-workout')).toBeNull();
    expect(screen.queryByTestId('set-save-e1-1')).toBeNull();
  });

  it('un entreno omitido (sin horas ni series) también enseña el resumen, no las filas de series', async () => {
    setUpServer({ log: { ...DONE_LOG, status: 'skipped', startedAt: null, finishedAt: null } });

    await openLogDirectly();

    expect(await screen.findByTestId('workout-summary')).toBeOnTheScreen();
    expect(screen.queryByTestId('workout-session')).toBeNull();
    expect(screen.queryByTestId('summary-duration')).toBeNull();
  });

  it('dice el día del entreno', async () => {
    setUpServer({ log: DONE_LOG, sets: THREE_SETS });

    await openLogDirectly();

    expect(await screen.findByText('Entreno del 9 de diciembre de 2026')).toBeOnTheScreen();
  });

  it('cuenta la duración, las series, las repeticiones, el volumen y los ejercicios hechos', async () => {
    setUpServer({ log: DONE_LOG, sets: THREE_SETS });

    await openLogDirectly();
    await screen.findByTestId('workout-summary');

    const stat = (testID: string) => within(screen.getByTestId(testID));
    expect(stat('summary-duration').getByText('45 minutos')).toBeOnTheScreen();
    expect(stat('summary-sets').getByText('3')).toBeOnTheScreen();
    expect(stat('summary-reps').getByText('27')).toBeOnTheScreen();
    // 60 × 8 + 60 × 7: la serie de fondos sin carga no suma volumen.
    expect(stat('summary-volume').getByText('900 kg')).toBeOnTheScreen();
    expect(stat('summary-exercises').getByText('2 de 2')).toBeOnTheScreen();
  });

  it('el volumen con decimales lleva coma', async () => {
    setUpServer({ log: DONE_LOG, sets: [set({ weightKg: 22.5, reps: 3 })] });

    await openLogDirectly();
    await screen.findByTestId('workout-summary');

    expect(screen.getByLabelText('Volumen: 67,5 kg')).toBeOnTheScreen();
  });

  it('cada cifra se lee junta con su etiqueta', async () => {
    setUpServer({ log: DONE_LOG, sets: THREE_SETS });

    await openLogDirectly();
    await screen.findByTestId('workout-summary');

    expect(screen.getByLabelText('Duración: 45 minutos')).toBeOnTheScreen();
    expect(screen.getByLabelText('Series: 3')).toBeOnTheScreen();
    expect(screen.getByLabelText('Repeticiones: 27')).toBeOnTheScreen();
    expect(screen.getByLabelText('Volumen: 900 kg')).toBeOnTheScreen();
    expect(screen.getByLabelText('Ejercicios: 2 de 2')).toBeOnTheScreen();
  });

  it('enseña las series de cada ejercicio, con la carga, las repeticiones y el RPE', async () => {
    setUpServer({ log: DONE_LOG, sets: THREE_SETS });

    await openLogDirectly();
    await screen.findByTestId('workout-summary');

    const bench = within(screen.getByTestId('summary-exercise-e1'));
    expect(bench.getByText('Press banca')).toBeOnTheScreen();
    expect(screen.getByTestId('summary-set-e1-1')).toHaveTextContent('Serie 1: 60 kg × 8, RPE 8,5');
    expect(screen.getByTestId('summary-set-e1-2')).toHaveTextContent('Serie 2: 60 kg × 7');
    // Sin carga se dicen las repeticiones (peso corporal).
    expect(screen.getByTestId('summary-set-e2-1')).toHaveTextContent('Serie 1: 12 repeticiones');
  });

  it('solo cuenta los ejercicios que se hicieron, y cuántos tenía el día', async () => {
    setUpServer({ log: DONE_LOG, sets: [set({ weightKg: 40, reps: 5 })] });

    await openLogDirectly();
    await screen.findByTestId('workout-summary');

    expect(screen.getByLabelText('Ejercicios: 1 de 2')).toBeOnTheScreen();
    expect(screen.queryByTestId('summary-exercise-e2')).toBeNull();
  });

  it('un entreno solo con series sin carga no enseña volumen', async () => {
    setUpServer({ log: DONE_LOG, sets: [set({ weightKg: null, reps: 10 })] });

    await openLogDirectly();
    await screen.findByTestId('workout-summary');

    expect(screen.queryByTestId('summary-volume')).toBeNull();
    expect(screen.getByLabelText('Series: 1')).toBeOnTheScreen();
  });

  it('una serie de un ejercicio que ya no está en la rutina no se cuenta', async () => {
    setUpServer({
      log: DONE_LOG,
      sets: [set({ weightKg: 40, reps: 5 }), set({ id: 's9', routineExerciseId: 'e-quitado' })],
    });

    await openLogDirectly();
    await screen.findByTestId('workout-summary');

    expect(screen.getByLabelText('Series: 1')).toBeOnTheScreen();
    expect(screen.getByLabelText('Repeticiones: 5')).toBeOnTheScreen();
  });

  it('un entreno sin series de los ejercicios del día lo dice', async () => {
    setUpServer({ log: DONE_LOG, sets: [] });

    await openLogDirectly();
    await screen.findByTestId('workout-summary');

    expect(screen.getByTestId('summary-none')).toHaveTextContent(
      'No hay ninguna serie registrada de los ejercicios de este día.',
    );
    expect(screen.getByLabelText('Ejercicios: 0 de 2')).toBeOnTheScreen();
  });

  it.each([
    [30, 'Menos de 1 minuto'],
    [60, '1 minuto'],
    [2700, '45 minutos'],
    [3600, '1 h 0 min'],
    [5400, '1 h 30 min'],
  ])('una duración de %i s se lee «%s»', async (seconds, expected) => {
    const finishedAt = new Date(Date.parse(STARTED_AT) + seconds * 1000).toISOString();
    setUpServer({ log: { ...DONE_LOG, finishedAt }, sets: THREE_SETS });

    await openLogDirectly();
    await screen.findByTestId('workout-summary');

    expect(within(screen.getByTestId('summary-duration')).getByText(expected)).toBeOnTheScreen();
  });

  it('sin la hora de inicio no enseña la duración', async () => {
    setUpServer({ log: { ...DONE_LOG, startedAt: null }, sets: THREE_SETS });

    await openLogDirectly();
    await screen.findByTestId('workout-summary');

    expect(screen.queryByTestId('summary-duration')).toBeNull();
    expect(screen.getByLabelText('Series: 3')).toBeOnTheScreen();
  });

  it('«Volver a Hoy» deja el entreno y vuelve a «Hoy»', async () => {
    setUpServer({ log: DONE_LOG, sets: THREE_SETS });
    await openLogDirectly();
    await screen.findByTestId('workout-summary');

    await fireEvent.press(screen.getByRole('button', { name: 'Volver a Hoy' }));

    await waitFor(() => {
      expect(screen).toHavePathname('/client');
    });
  });

  it('si el día del entreno ya no está en la rutina, lo dice en vez del resumen', async () => {
    setUpServer({ log: { ...DONE_LOG, planDayId: 'd-borrado' }, sets: THREE_SETS });

    await openLogDirectly();

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'El día de este entreno ya no está en tu rutina. Puede que tu profesional la haya cambiado.',
    );
    expect(screen.queryByTestId('workout-summary')).toBeNull();
  });
});

describe('descartar el entreno (T5.5)', () => {
  it('pide confirmación, con el botón de borrar destructivo, y cancelar no borra', async () => {
    setUpServer({ log: OPEN_LOG, sets: THREE_SETS });
    const alert = spyOnAlert();
    await continueSession();

    await fireEvent.press(screen.getByRole('button', { name: 'Descartar entreno' }));

    expect(alert).toHaveBeenCalledTimes(1);
    expect(alert.mock.calls[0]?.[0]).toBe('¿Descartar el entreno?');
    expect(alert.mock.calls[0]?.[1]).toBe(
      'Se borrará este entreno con todas sus series y no se puede deshacer.',
    );
    const buttons = alert.mock.calls[0]?.[2] ?? [];
    expect(buttons.map((button) => button.text)).toEqual(['Cancelar', 'Descartar']);
    expect(buttons[0]?.style).toBe('cancel');
    expect(buttons[1]?.style).toBe('destructive');
    expect(sessions.discard).not.toHaveBeenCalled();
    expect(screen.getByTestId('workout-session')).toBeOnTheScreen();
  });

  it('se puede descartar un entreno sin ninguna serie', async () => {
    setUpServer({ log: OPEN_LOG });
    await continueSession();

    expect(discardButton()).toBeEnabled();
  });

  it('al confirmar borra el entreno, vuelve a «Hoy» y deja empezar otro', async () => {
    setUpServer({ log: OPEN_LOG, sets: THREE_SETS });
    const alert = spyOnAlert();
    await continueSession();
    await fireEvent.press(discardButton());

    await pressAlertButton(alert, 'Descartar');

    await waitFor(() => {
      expect(screen).toHavePathname('/client');
    });
    expect(sessions.discard).toHaveBeenCalledTimes(1);
    expect(sessions.discard.mock.calls[0]?.[0]).toMatchObject({ id: 'log-1', clientId: 'cli-1' });
    await fireEvent.press(await screen.findByRole('button', { name: 'Empuje, 2 ejercicios' }));
    expect(await screen.findByRole('button', { name: 'Empezar entreno' })).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Continuar entreno' })).toBeNull();
  });

  it('mientras descarta, los dos botones esperan y no enseña «no encontramos este entreno»', async () => {
    setUpServer({ log: OPEN_LOG, sets: THREE_SETS });
    const alert = spyOnAlert();
    const release = holdNext(sessions.discard);
    await continueSession();
    await fireEvent.press(discardButton());

    await pressAlertButton(alert, 'Descartar');

    await waitFor(() => {
      expect(discardButton()).toBeDisabled();
    });
    expect(finishButton()).toBeDisabled();
    await act(async () => {
      release();
    });
    await waitFor(() => {
      expect(screen).toHavePathname('/client');
    });
    expect(screen.queryByText(/No encontramos este entreno/)).toBeNull();
  });

  it('si se sale del entreno mientras se descarta, no vuelve a «Hoy» por su cuenta al terminar', async () => {
    setUpServer({ log: OPEN_LOG, sets: THREE_SETS });
    const alert = spyOnAlert();
    const release = holdNext(sessions.discard);
    await continueSession();
    await fireEvent.press(discardButton());
    await pressAlertButton(alert, 'Descartar');

    await testRouter.back('/client/workout/d1');
    await act(async () => {
      release();
    });

    expect(screen).toHavePathname('/client/workout/d1');
  });

  it('si descartar falla, avisa con el texto del error, el entreno sigue y «Reintentar» lo borra', async () => {
    setUpServer({ log: OPEN_LOG, sets: THREE_SETS });
    sessions.discard.mockRejectedValueOnce(new AppError('local_storage'));
    const alert = spyOnAlert();
    await continueSession();
    await fireEvent.press(discardButton());

    await pressAlertButton(alert, 'Descartar');

    const toast = await screen.findByTestId('toast');
    expect(within(toast).getByText(LOCAL_TEXT)).toBeOnTheScreen();
    expect(screen.getByTestId('workout-session')).toBeOnTheScreen();

    await fireEvent.press(within(toast).getByRole('button', { name: 'Reintentar' }));

    await waitFor(() => {
      expect(screen).toHavePathname('/client');
    });
    expect(sessions.discard).toHaveBeenCalledTimes(2);
    expect(alert).toHaveBeenCalledTimes(1);
  });
});

describe('«la última vez» de cada ejercicio (T5.5)', () => {
  const LAST = past('old-2', '2026-12-07', [
    pastSet('e1', 2, 7, 60),
    pastSet('e1', 1, 8, 60),
    pastSet('e2', 1, 12, null),
  ]);
  const OLDER = past('old-1', '2026-12-02', [pastSet('e1', 1, 8, 57.5)]);

  /** Lo de la última vez de esa serie, o `null` si aquella vez no se hizo. */
  const previous = (exerciseId: string, setIndex: number) =>
    screen.queryByTestId(`set-previous-${exerciseId}-${setIndex}`);

  it('enseña el día y, en cada serie, lo que se hizo en ESA serie', async () => {
    setUpServer({ log: OPEN_LOG, history: [LAST, OLDER] });

    await continueSession();

    expect(await screen.findByTestId('last-time-e1')).toHaveTextContent(
      'Última vez: 7 de diciembre de 2026',
    );
    expect(previous('e1', 1)).toHaveTextContent('Anterior: 60 kg × 8');
    expect(previous('e1', 2)).toHaveTextContent('Anterior: 60 kg × 7');
    expect(previous('e1', 3)).toBeNull();
  });

  it('las cargas con decimales llevan coma', async () => {
    setUpServer({ log: OPEN_LOG, history: [OLDER] });

    await continueSession();
    await screen.findByTestId('last-time-e1');

    expect(previous('e1', 1)).toHaveTextContent('Anterior: 57,5 kg × 8');
    await nextExercise();
    expect(screen.queryByTestId('last-time-e2')).toBeNull();
  });

  it('un ejercicio sin carga la última vez dice las repeticiones', async () => {
    setUpServer({ log: OPEN_LOG, history: [LAST] });

    await continueSession();
    await nextExercise();
    await screen.findByTestId('last-time-e2');

    expect(previous('e2', 1)).toHaveTextContent('Anterior: 12 repeticiones');
  });

  it('cada ejercicio mira el último entreno en que se hizo ÉL', async () => {
    const onlyDips = past('old-3', '2026-12-08', [pastSet('e2', 1, 10, null)]);
    setUpServer({ log: OPEN_LOG, history: [onlyDips, LAST, OLDER] });

    await continueSession();

    expect(await screen.findByTestId('last-time-e1')).toHaveTextContent(
      'Última vez: 7 de diciembre de 2026',
    );
    await nextExercise();
    expect(screen.getByTestId('last-time-e2')).toHaveTextContent(
      'Última vez: 8 de diciembre de 2026',
    );
    expect(previous('e2', 1)).toHaveTextContent('Anterior: 10 repeticiones');
  });

  it('sin entrenos anteriores no enseña nada', async () => {
    setUpServer({ log: OPEN_LOG, history: [] });

    await continueSession();
    await waitFor(() => {
      expect(sessions.recentCompleted).toHaveBeenCalled();
    });

    expect(screen.queryByTestId('last-time-e1')).toBeNull();
    await nextExercise();
    expect(screen.queryByTestId('last-time-e2')).toBeNull();
  });

  it('pide los entrenos recientes del MISMO día de la rutina', async () => {
    setUpServer({ log: OPEN_LOG });

    await continueSession();

    await waitFor(() => {
      expect(sessions.recentCompleted).toHaveBeenCalledWith('cli-1', 'd1');
    });
  });

  it('no rellena los campos de las series con lo de la última vez', async () => {
    setUpServer({ log: OPEN_LOG, history: [LAST] });

    await continueSession();
    await screen.findByTestId('last-time-e1');

    expect(screen.getByTestId('set-weight-e1-1').props.value).toBe('');
    expect(screen.getByTestId('set-reps-e1-1').props.value).toBe('');
  });

  it('si no se puede leer, el entreno sigue igual y no avisa de nada', async () => {
    setUpServer({ log: OPEN_LOG });
    sessions.recentCompleted.mockRejectedValue(new AppError('forbidden'));

    await continueSession();
    await waitFor(() => {
      expect(sessions.recentCompleted).toHaveBeenCalled();
    });

    expect(screen.getByTestId('set-save-e1-1')).toBeOnTheScreen();
    expect(screen.queryByTestId('last-time-e1')).toBeNull();
    expect(screen.queryByTestId('toast')).toBeNull();
  });
});
