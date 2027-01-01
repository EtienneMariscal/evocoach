import { onlineManager } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { testRouter } from 'expo-router/testing-library';
import { Alert, Dimensions } from 'react-native';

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
import type { WorkoutDay, WorkoutExercise, WorkoutPlan } from '@/features/workouts/domain/routine';
import type { PastWorkout } from '@/features/workouts/domain/last-time';
import { withSet, type SetLog, type WorkoutSession } from '@/features/workouts/domain/session';
import { renderApp } from '@/testing/render-app';
import { flat, mockNativeSettings, themeFor } from '@/ui/test-utils';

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

// Ids distintos y predecibles: con el reloj parado el generador real daría el mismo id dos veces y no se vería si un reintento lo cambia.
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

const NETWORK_TEXT = 'No hay conexión. Comprueba tu red e inténtalo de nuevo.';
// Escribir va a la cola del dispositivo: lo que puede fallar es guardar allí, no la red.
const LOCAL_TEXT = 'No se ha podido guardar en este dispositivo. Inténtalo de nuevo.';

// Un reloj fijo (miércoles 9 de diciembre de 2026): el día en que se empieza no depende del día en que se ejecutan las pruebas.
const NOW = new Date(2026, 11, 9, 12, 0, 0);
const TODAY = '2026-12-09';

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

/** Una rutina de dos días SIN días de la semana: el cliente elige el día que entrena. */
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

/** El «servidor» de las pruebas: el entreno y las series que hay guardados. */
let log: ServerLog | null;
let serverSets: readonly SetLog[];

function setUpServer(initial: { log?: ServerLog | null; sets?: readonly SetLog[] } = {}) {
  log = initial.log ?? null;
  serverSets = initial.sets ?? [];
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
}

const OPEN_LOG: ServerLog = {
  id: 'log-1',
  planDayId: 'd1',
  localDate: TODAY,
  status: 'in_progress',
  startedAt: '2026-12-09T10:30:00.000Z',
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

/** Abre «Hoy» como lo vería un cliente con el alta completa, y entra en el día «Empuje». */
async function openDay(name = 'Empuje, 2 ejercicios') {
  useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
  onboarding.readState.mockResolvedValue({ completed: true, role: 'client' });
  await renderApp('/client');
  await fireEvent.press(await screen.findByRole('button', { name }));
  await screen.findByTestId('workout-day');
}

/** Abre «Hoy», el día «Empuje» y empieza el entreno hasta ver su sesión. */
async function openSession() {
  await openDay();
  await fireEvent.press(await screen.findByRole('button', { name: 'Empezar entreno' }));
  await screen.findByTestId('workout-session');
}

/** Entra en la sesión de un entreno que ya estaba en curso (desde «Continuar entreno»). */
async function continueSession(name?: string) {
  await openDay(name);
  await fireEvent.press(await screen.findByRole('button', { name: 'Continuar entreno' }));
  await screen.findByTestId('workout-session');
}

/** Pasa al ejercicio siguiente (se ve uno cada vez, ADR 0110). */
async function nextExercise() {
  await fireEvent.press(screen.getByTestId('session-next-exercise'));
}

/** Escribe en los campos de una serie. */
async function fill(
  exerciseId: string,
  setIndex: number,
  values: { weight?: string; reps?: string; rpe?: string },
) {
  const field = (name: string) => screen.getByTestId(`set-${name}-${exerciseId}-${setIndex}`);
  if (values.weight !== undefined) {
    await fireEvent.changeText(field('weight'), values.weight);
  }
  if (values.reps !== undefined) {
    await fireEvent.changeText(field('reps'), values.reps);
  }
  if (values.rpe !== undefined) {
    await fireEvent.changeText(field('rpe'), values.rpe);
  }
}

const saveButton = (exerciseId: string, setIndex: number) =>
  screen.getByTestId(`set-save-${exerciseId}-${setIndex}`);

/** La PRÓXIMA escritura de empezar no termina hasta llamar a lo que devuelve (y entonces hace lo de siempre). */
function holdNextStart() {
  const normal = sessions.start.getMockImplementation();
  let release: () => void = () => undefined;
  sessions.start.mockImplementationOnce(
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

/** La PRÓXIMA escritura de una serie no termina hasta llamar a lo que devuelve (y entonces hace lo de siempre). */
function holdNextSave() {
  const normal = sessions.saveSet.getMockImplementation();
  let release: () => void = () => undefined;
  sessions.saveSet.mockImplementationOnce(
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
  sessions.recentCompleted.mockReset().mockResolvedValue([]);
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

describe('el día de la rutina: empezar o continuar el entreno (T5.4)', () => {
  it('sin entreno en curso ofrece «Empezar entreno»', async () => {
    await openDay();

    expect(await screen.findByRole('button', { name: 'Empezar entreno' })).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Continuar entreno' })).toBeNull();
    expect(sessions.openFor).toHaveBeenCalledWith('cli-1', 'd1', TODAY);
  });

  it('con un entreno de hoy en curso ofrece «Continuar entreno» y no deja empezar otro', async () => {
    setUpServer({ log: OPEN_LOG });

    await openDay();

    expect(await screen.findByRole('button', { name: 'Continuar entreno' })).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Empezar entreno' })).toBeNull();
  });

  it('un entreno en curso de OTRO día del calendario no cuenta: se ofrece empezar', async () => {
    setUpServer({ log: { ...OPEN_LOG, localDate: '2026-12-08' } });

    await openDay();

    expect(await screen.findByRole('button', { name: 'Empezar entreno' })).toBeOnTheScreen();
  });

  it('hasta saber si hay uno en curso no ofrece nada (dice que carga)', async () => {
    let resolve: (id: string | null) => void = () => undefined;
    sessions.openFor.mockReturnValue(
      new Promise<string | null>((done) => {
        resolve = done;
      }),
    );

    await openDay();

    expect(await screen.findByText('Cargando tu entreno…')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Empezar entreno' })).toBeNull();
    resolve(null);
    expect(await screen.findByRole('button', { name: 'Empezar entreno' })).toBeOnTheScreen();
  });

  it('si no se puede saber si hay uno en curso, enseña el fallo y «Reintentar»', async () => {
    sessions.openFor.mockRejectedValueOnce(new AppError('network'));

    await openDay();

    expect(await screen.findByRole('alert')).toHaveTextContent(NETWORK_TEXT);
    expect(screen.queryByRole('button', { name: 'Empezar entreno' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByRole('button', { name: 'Empezar entreno' })).toBeOnTheScreen();
  });

  it('un día sin ejercicios no ofrece empezar', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    onboarding.readState.mockResolvedValue({ completed: true, role: 'client' });
    await renderApp('/client');
    await fireEvent.press(await screen.findByRole('button', { name: 'Tirón, 0 ejercicios' }));
    await screen.findByTestId('workout-day');

    expect(screen.queryByRole('button', { name: 'Empezar entreno' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Continuar entreno' })).toBeNull();
  });

  it('«Empezar entreno» crea el entreno de ese día con la fecha de hoy y abre su sesión', async () => {
    await openDay();

    await fireEvent.press(await screen.findByRole('button', { name: 'Empezar entreno' }));

    await screen.findByTestId('workout-session');
    expect(sessions.start).toHaveBeenCalledTimes(1);
    const sent = sessions.start.mock.calls[0]?.[0];
    expect(sent).toMatchObject({
      clientId: 'cli-1',
      planDayId: 'd1',
      localDate: TODAY,
    });
    // El plan lo saca el servidor del día de la rutina: ya no se manda.
    expect(Object.keys(sent ?? {})).not.toContain('planId');
    expect(screen).toHavePathname(`/client/workout/session/${sent?.id}`);
  });

  it('mientras empieza, el botón está ocupado', async () => {
    const release = holdNextStart();
    await openDay();

    await fireEvent.press(await screen.findByRole('button', { name: 'Empezar entreno' }));

    await waitFor(() => {
      expect(screen.getByTestId('start-workout')).toBeDisabled();
    });
    await act(async () => {
      release();
    });
    expect(await screen.findByTestId('workout-session')).toBeOnTheScreen();
  });

  it('si se sale del día mientras empieza, no abre la sesión al terminar', async () => {
    const release = holdNextStart();
    await openDay();
    await fireEvent.press(await screen.findByRole('button', { name: 'Empezar entreno' }));

    await testRouter.back('/client');
    await act(async () => {
      release();
    });

    expect(screen).toHavePathname('/client');
    expect(screen.queryByTestId('workout-session')).toBeNull();
  });

  it('si se cruza la medianoche con el día abierto, «Continuar» sigue al entreno recién empezado', async () => {
    jest.setSystemTime(new Date(2026, 11, 9, 23, 55, 0));
    await openDay();
    await screen.findByRole('button', { name: 'Empezar entreno' });
    jest.setSystemTime(new Date(2026, 11, 10, 0, 5, 0));

    await fireEvent.press(screen.getByRole('button', { name: 'Empezar entreno' }));

    await screen.findByTestId('workout-session');
    expect(sessions.start.mock.calls[0]?.[0].localDate).toBe('2026-12-10');
    await testRouter.back('/client/workout/d1');
    expect(await screen.findByRole('button', { name: 'Continuar entreno' })).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Empezar entreno' })).toBeNull();
  });

  it('«Continuar entreno» abre el entreno en curso sin crear otro', async () => {
    setUpServer({ log: OPEN_LOG });

    await continueSession();

    expect(screen).toHavePathname('/client/workout/session/log-1');
    expect(sessions.start).not.toHaveBeenCalled();
  });

  it('si empezar falla, avisa con el texto del error y «Reintentar» repite LO MISMO', async () => {
    sessions.start.mockRejectedValueOnce(new AppError('local_storage'));
    await openDay();

    await fireEvent.press(await screen.findByRole('button', { name: 'Empezar entreno' }));

    const toast = await screen.findByTestId('toast');
    expect(within(toast).getByText(LOCAL_TEXT)).toBeOnTheScreen();
    expect(screen.queryByTestId('workout-session')).toBeNull();

    await fireEvent.press(within(toast).getByRole('button', { name: 'Reintentar' }));

    await screen.findByTestId('workout-session');
    expect(sessions.start).toHaveBeenCalledTimes(2);
    expect(sessions.start.mock.calls[1]?.[0]).toEqual(sessions.start.mock.calls[0]?.[0]);
  });
});

describe('la sesión de entreno (T5.4)', () => {
  it('enseña los ejercicios del día con una fila por serie y lo que toca hacer', async () => {
    await openSession();

    expect(screen.getByText('Ejercicio 1 de 2')).toBeOnTheScreen();
    expect(screen.getByText('Press banca')).toBeOnTheScreen();
    expect(screen.queryByText('Fondos')).toBeNull();
    expect(screen.getByText('4 series de 6–8 reps')).toBeOnTheScreen();
    expect(screen.getByText('Pausa de un segundo en el pecho.')).toBeOnTheScreen();
    for (const setIndex of [1, 2, 3, 4]) {
      expect(screen.getByTestId(`set-row-e1-${setIndex}`)).toBeOnTheScreen();
    }
    expect(screen.queryByTestId('set-row-e1-5')).toBeNull();
    expect(screen.queryByTestId('set-row-e2-1')).toBeNull();
    expect(screen.queryByTestId('rest-timer')).toBeNull();

    await nextExercise();
    expect(screen.getByText('Fondos')).toBeOnTheScreen();
    for (const setIndex of [1, 2, 3]) {
      expect(screen.getByTestId(`set-row-e2-${setIndex}`)).toBeOnTheScreen();
    }
    expect(screen.queryByTestId('set-row-e1-1')).toBeNull();
  });

  it('las repeticiones sugieren las que tocan (el rango del profesional)', async () => {
    await openSession();

    expect(screen.getByTestId('set-reps-e1-1').props.placeholder).toBe('6–8');
    await nextExercise();
    expect(screen.getByTestId('set-reps-e2-1').props.placeholder).toBe('10');
  });

  it('cada campo dice en voz alta de qué serie y de qué ejercicio es: a la vista se llaman igual', async () => {
    await openSession();

    const fields = [
      ['weight', 'Carga (kg)'],
      ['reps', 'Repeticiones'],
      ['rpe', 'RPE'],
    ];
    for (const [field, label] of fields) {
      expect(screen.getByTestId(`set-${field}-e1-2`)).toHaveAccessibleName(
        `${label}, serie 2 de Press banca`,
      );
    }
    await nextExercise();
    for (const [field, label] of fields) {
      expect(screen.getByTestId(`set-${field}-e2-1`)).toHaveAccessibleName(
        `${label}, serie 1 de Fondos`,
      );
    }
  });

  it('las series ya registradas salen guardadas, con sus valores, al abrir la sesión', async () => {
    setUpServer({ log: OPEN_LOG, sets: [set({ weightKg: 72.5, rpe: 7.5 })] });

    await continueSession();

    expect(screen.getByTestId('set-weight-e1-1').props.value).toBe('72,5');
    expect(screen.getByTestId('set-reps-e1-1').props.value).toBe('8');
    expect(screen.getByTestId('set-rpe-e1-1').props.value).toBe('7,5');
    // Al guardarla, el lector de pantalla lo dice sin ir a buscarlo.
    expect(screen.getByTestId('set-saved-e1-1').parent?.props.accessibilityLiveRegion).toBe(
      'polite',
    );
    expect(screen.getByTestId('set-saved-e1-1')).toHaveTextContent('Guardada');
    expect(
      screen.getByRole('button', { name: 'Actualizar serie 1 de Press banca' }),
    ).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Borrar serie 1 de Press banca' })).toBeOnTheScreen();
    // Lo que se ve en los botones: actualizar la registrada, guardar las demás; «Borrar» solo en la registrada.
    expect(within(saveButton('e1', 1)).getByText('Actualizar serie 1')).toBeOnTheScreen();
    expect(within(saveButton('e1', 2)).getByText('Guardar serie 2')).toBeOnTheScreen();
    expect(screen.getByTestId('set-remove-e1-1')).toBeOnTheScreen();
    expect(screen.queryByTestId('set-remove-e1-2')).toBeNull();
    // Las demás siguen sin registrar.
    expect(screen.queryByTestId('set-saved-e1-2')).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Guardar serie 2 de Press banca' }),
    ).toBeOnTheScreen();
  });

  it('una serie con más número que las planificadas sale igual', async () => {
    setUpServer({ log: OPEN_LOG, sets: [set({ id: 's9', routineExerciseId: 'e2', setIndex: 5 })] });

    await continueSession();
    await nextExercise();

    expect(screen.getByTestId('set-saved-e2-5')).toBeOnTheScreen();
    expect(screen.getByTestId('set-weight-e2-5').props.value).toBe('');
  });

  it('guardar una serie la manda con lo escrito y la deja guardada', async () => {
    await openSession();
    await fill('e1', 1, { weight: '72,5', reps: '8', rpe: '7,5' });

    await fireEvent.press(saveButton('e1', 1));

    await waitFor(() => {
      expect(screen.getByTestId('set-saved-e1-1')).toHaveTextContent('Guardada');
    });
    expect(sessions.saveSet).toHaveBeenCalledTimes(1);
    expect(sessions.saveSet.mock.calls[0]?.[0]).toMatchObject({
      clientId: 'cli-1',
      workoutLogId: log?.id,
      routineExerciseId: 'e1',
      setIndex: 1,
      reps: 8,
      weightKg: 72.5,
      rpe: 7.5,
    });
    expect(
      screen.getByRole('button', { name: 'Actualizar serie 1 de Press banca' }),
    ).toBeOnTheScreen();
    // El campo se enseña normalizado, con coma.
    expect(screen.getByTestId('set-weight-e1-1').props.value).toBe('72,5');
  });

  it('una serie con la carga escrita con punto se guarda y se enseña con coma', async () => {
    await openSession();
    await fill('e1', 1, { weight: '72.5', reps: '8' });

    await fireEvent.press(saveButton('e1', 1));

    await waitFor(() => {
      expect(screen.getByTestId('set-saved-e1-1')).toBeOnTheScreen();
    });
    expect(sessions.saveSet.mock.calls[0]?.[0].weightKg).toBe(72.5);
    expect(screen.getByTestId('set-weight-e1-1').props.value).toBe('72,5');
  });

  it('una serie sin carga ni RPE se guarda con null (peso corporal)', async () => {
    await openSession();
    await nextExercise();
    await fill('e2', 1, { reps: '12' });

    await fireEvent.press(saveButton('e2', 1));

    await waitFor(() => {
      expect(screen.getByTestId('set-saved-e2-1')).toBeOnTheScreen();
    });
    expect(sessions.saveSet.mock.calls[0]?.[0]).toMatchObject({
      reps: 12,
      weightKg: null,
      rpe: null,
    });
  });

  it('cada serie se guarda por separado: las demás siguen sin registrar', async () => {
    await openSession();
    await fill('e1', 1, { reps: '8' });
    await fill('e1', 2, { reps: '7' });

    await fireEvent.press(saveButton('e1', 2));

    await waitFor(() => {
      expect(screen.getByTestId('set-saved-e1-2')).toBeOnTheScreen();
    });
    expect(screen.queryByTestId('set-saved-e1-1')).toBeNull();
    expect(sessions.saveSet).toHaveBeenCalledTimes(1);
    expect(sessions.saveSet.mock.calls[0]?.[0]).toMatchObject({ setIndex: 2, reps: 7 });
  });

  it('sin repeticiones no guarda y dice por qué', async () => {
    await openSession();
    await fill('e1', 1, { weight: '40' });

    await fireEvent.press(saveButton('e1', 1));

    expect(await screen.findByText('Escribe las repeticiones que has hecho.')).toBeOnTheScreen();
    expect(sessions.saveSet).not.toHaveBeenCalled();
    expect(screen.queryByTestId('set-saved-e1-1')).toBeNull();
  });

  it('valores fuera de rango o que no son números no se guardan', async () => {
    await openSession();
    await fill('e1', 1, { weight: '2000', reps: '8,5', rpe: '11' });

    await fireEvent.press(saveButton('e1', 1));

    expect(await screen.findByText('La carga va de 0 a 1.000 kg.')).toBeOnTheScreen();
    expect(screen.getByText('Escribe un número entero de repeticiones.')).toBeOnTheScreen();
    expect(screen.getByText('El RPE va de 1 a 10.')).toBeOnTheScreen();
    expect(sessions.saveSet).not.toHaveBeenCalled();
  });

  it('si guardar falla, avisa con el texto del error, conserva lo escrito y «Reintentar» repite la misma serie', async () => {
    sessions.saveSet.mockRejectedValueOnce(new AppError('local_storage'));
    await openSession();
    await fill('e1', 1, { weight: '70', reps: '8' });

    await fireEvent.press(saveButton('e1', 1));

    const toast = await screen.findByTestId('toast');
    expect(within(toast).getByText(LOCAL_TEXT)).toBeOnTheScreen();
    expect(screen.queryByTestId('set-saved-e1-1')).toBeNull();
    expect(screen.getByTestId('set-weight-e1-1').props.value).toBe('70');
    expect(screen.getByTestId('set-reps-e1-1').props.value).toBe('8');

    await fireEvent.press(within(toast).getByRole('button', { name: 'Reintentar' }));

    await waitFor(() => {
      expect(screen.getByTestId('set-saved-e1-1')).toBeOnTheScreen();
    });
    expect(sessions.saveSet).toHaveBeenCalledTimes(2);
    // El mismo id: si la primera escritura sí llegó y solo se perdió la respuesta, no se crean dos series.
    expect(sessions.saveSet.mock.calls[1]?.[0].id).toBe(sessions.saveSet.mock.calls[0]?.[0].id);
  });

  it('corregir una serie ya guardada la actualiza con SU id y no empieza otro descanso', async () => {
    await openSession();
    await fill('e1', 1, { weight: '70', reps: '8' });
    await fireEvent.press(saveButton('e1', 1));
    await waitFor(() => {
      expect(screen.getByTestId('set-saved-e1-1')).toBeOnTheScreen();
    });
    const firstId = sessions.saveSet.mock.calls[0]?.[0].id;
    await fireEvent.press(screen.getByTestId('rest-timer-skip'));
    expect(screen.queryByTestId('rest-timer')).toBeNull();

    await fill('e1', 1, { reps: '10' });
    await fireEvent.press(
      screen.getByRole('button', { name: 'Actualizar serie 1 de Press banca' }),
    );

    await waitFor(() => {
      expect(sessions.saveSet).toHaveBeenCalledTimes(2);
    });
    expect(sessions.saveSet.mock.calls[1]?.[0]).toMatchObject({ id: firstId, reps: 10 });
    expect(screen.queryByTestId('rest-timer')).toBeNull();
  });

  it('borrar una serie pide confirmación y la deja sin registrar y con los campos vacíos', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    setUpServer({ log: OPEN_LOG, sets: [set({ weightKg: 72.5 })] });
    await continueSession();

    await fireEvent.press(screen.getByRole('button', { name: 'Borrar serie 1 de Press banca' }));

    expect(alert).toHaveBeenCalledTimes(1);
    expect(alert.mock.calls[0]?.[0]).toBe('¿Borrar la serie 1 de Press banca?');
    expect(sessions.removeSet).not.toHaveBeenCalled();
    const buttons = alert.mock.calls[0]?.[2] ?? [];
    expect(buttons.map((button) => button.text)).toEqual(['Cancelar', 'Borrar']);
    expect(buttons[1]?.style).toBe('destructive');

    await act(async () => {
      buttons[1]?.onPress?.();
    });

    await waitFor(() => {
      expect(screen.queryByTestId('set-saved-e1-1')).toBeNull();
    });
    expect(sessions.removeSet).toHaveBeenCalledTimes(1);
    expect(sessions.removeSet.mock.calls[0]?.[0]).toMatchObject({
      clientId: 'cli-1',
      workoutLogId: 'log-1',
      routineExerciseId: 'e1',
      setIndex: 1,
    });
    expect(screen.getByTestId('set-weight-e1-1').props.value).toBe('');
    expect(screen.getByTestId('set-reps-e1-1').props.value).toBe('');
    expect(
      screen.getByRole('button', { name: 'Guardar serie 1 de Press banca' }),
    ).toBeOnTheScreen();
  });

  it('cancelar el borrado no toca nada', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    setUpServer({ log: OPEN_LOG, sets: [set()] });
    await continueSession();

    await fireEvent.press(screen.getByRole('button', { name: 'Borrar serie 1 de Press banca' }));
    const cancel = alert.mock.calls[0]?.[2]?.[0];

    expect(cancel?.style).toBe('cancel');
    expect(sessions.removeSet).not.toHaveBeenCalled();
    expect(screen.getByTestId('set-saved-e1-1')).toBeOnTheScreen();
  });

  it('si borrar falla, avisa con «Reintentar» y la serie sigue guardada', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    setUpServer({ log: OPEN_LOG, sets: [set()] });
    sessions.removeSet.mockRejectedValueOnce(new AppError('local_storage'));
    await continueSession();
    await fireEvent.press(screen.getByRole('button', { name: 'Borrar serie 1 de Press banca' }));

    await act(async () => {
      alert.mock.calls[0]?.[2]?.[1]?.onPress?.();
    });

    const toast = await screen.findByTestId('toast');
    expect(within(toast).getByText(LOCAL_TEXT)).toBeOnTheScreen();
    expect(screen.getByTestId('set-saved-e1-1')).toBeOnTheScreen();

    await fireEvent.press(within(toast).getByRole('button', { name: 'Reintentar' }));

    await waitFor(() => {
      expect(screen.queryByTestId('set-saved-e1-1')).toBeNull();
    });
    expect(sessions.removeSet).toHaveBeenCalledTimes(2);
  });

  it('si falla y se vuelve a pulsar «Guardar» sin usar el aviso, es la misma serie (mismo id)', async () => {
    sessions.saveSet.mockRejectedValueOnce(new AppError('local_storage'));
    await openSession();
    await fill('e1', 1, { reps: '8' });
    await fireEvent.press(saveButton('e1', 1));
    await screen.findByTestId('toast');
    // La fila ya se ha repintado tras el fallo (botón libre otra vez): el id que mande ahora no puede ser uno nuevo.
    await waitFor(() => {
      expect(saveButton('e1', 1)).toBeEnabled();
    });

    await fireEvent.press(saveButton('e1', 1));

    await waitFor(() => {
      expect(screen.getByTestId('set-saved-e1-1')).toBeOnTheScreen();
    });
    expect(sessions.saveSet.mock.calls[1]?.[0].id).toBe(sessions.saveSet.mock.calls[0]?.[0].id);
  });

  it('corregir una serie registrada antes de abrir la sesión la actualiza con el id que ya tiene', async () => {
    setUpServer({ log: OPEN_LOG, sets: [set({ id: 's-previa', reps: 8 })] });
    await continueSession();
    await fill('e1', 1, { reps: '9' });

    await fireEvent.press(
      screen.getByRole('button', { name: 'Actualizar serie 1 de Press banca' }),
    );

    await waitFor(() => {
      expect(sessions.saveSet).toHaveBeenCalledTimes(1);
    });
    expect(sessions.saveSet.mock.calls[0]?.[0]).toMatchObject({ id: 's-previa', reps: 9 });
  });

  it('mientras se guarda, «Actualizar» queda ocupado y «Borrar» desactivado', async () => {
    setUpServer({ log: OPEN_LOG, sets: [set()] });
    const release = holdNextSave();
    await continueSession();
    await fill('e1', 1, { reps: '10' });

    await fireEvent.press(saveButton('e1', 1));

    await waitFor(() => {
      expect(saveButton('e1', 1)).toBeDisabled();
    });
    expect(screen.getByTestId('set-remove-e1-1')).toBeDisabled();
    await act(async () => {
      release();
    });
    await waitFor(() => {
      expect(saveButton('e1', 1)).toBeEnabled();
    });
    expect(screen.getByTestId('set-remove-e1-1')).toBeEnabled();
  });

  it('las filas de un ejercicio no dependen de las series registradas de otro', async () => {
    setUpServer({ log: OPEN_LOG, sets: [set({ id: 's9', routineExerciseId: 'e2', setIndex: 5 })] });

    await continueSession();

    expect(screen.queryByTestId('set-row-e1-5')).toBeNull();
    await nextExercise();
    expect(screen.getByTestId('set-row-e2-5')).toBeOnTheScreen();
  });

  it('con la serie 50 ya no deja añadir más (el tope de la base de datos)', async () => {
    setUpServer({ log: OPEN_LOG, sets: [set({ id: 's50', setIndex: 50 })] });

    await continueSession();

    expect(screen.getByTestId('set-row-e1-50')).toBeOnTheScreen();
    expect(screen.queryByTestId('session-add-set-e1')).toBeNull();
    await nextExercise();
    expect(screen.getByTestId('session-add-set-e2')).toBeOnTheScreen();
  });

  it('los botones de cada ejercicio llevan su nombre (el texto visible se repite)', async () => {
    await openSession();

    const expectButtons = (name: string) => {
      expect(screen.getByRole('button', { name: `Añadir una serie a ${name}` })).toBeOnTheScreen();
      expect(screen.getByRole('button', { name: `Ver la ficha de ${name}` })).toBeOnTheScreen();
    };
    expectButtons('Press banca');
    await nextExercise();
    expectButtons('Fondos');
  });

  it('«Añadir una serie» enseña una fila más del ejercicio', async () => {
    await openSession();
    await nextExercise();
    expect(screen.queryByTestId('set-row-e2-4')).toBeNull();

    await fireEvent.press(screen.getByTestId('session-add-set-e2'));

    expect(screen.getByTestId('set-row-e2-4')).toBeOnTheScreen();
    expect(screen.queryByTestId('set-row-e2-5')).toBeNull();
    // Los demás ejercicios no cambian.
    await fireEvent.press(screen.getByTestId('session-previous-exercise'));
    expect(screen.queryByTestId('set-row-e1-5')).toBeNull();
  });

  it('«Ver la ficha» abre la ficha del ejercicio', async () => {
    await openSession();

    await fireEvent.press(screen.getByTestId('session-sheet-e1'));

    await waitFor(() => {
      expect(screen).toHavePathname('/client/workout/exercise/e1');
    });
  });
});

describe('el descanso entre series (T5.4)', () => {
  /** Guarda la primera serie de «Press banca» (descanso de 120 s). */
  async function saveBenchSet() {
    await fill('e1', 1, { weight: '70', reps: '8' });
    await fireEvent.press(saveButton('e1', 1));
    await waitFor(() => {
      expect(screen.getByTestId('rest-timer')).toBeOnTheScreen();
    });
  }

  it('al guardar una serie con descanso empieza la cuenta atrás con el descanso del ejercicio', async () => {
    await openSession();
    await saveBenchSet();

    expect(screen.getByTestId('rest-timer-clock')).toHaveTextContent('2:00');
    expect(screen.getByText('Descanso')).toBeOnTheScreen();
  });

  it('cuenta atrás cada segundo', async () => {
    await openSession();
    await saveBenchSet();

    await act(async () => {
      await jest.advanceTimersByTimeAsync(5000);
    });

    expect(screen.getByTestId('rest-timer-clock')).toHaveTextContent('1:55');
  });

  it('al llegar a cero dice «Descanso terminado»', async () => {
    await openSession();
    await saveBenchSet();

    await act(async () => {
      await jest.advanceTimersByTimeAsync(120_000);
    });

    expect(screen.getByTestId('rest-timer-clock')).toHaveTextContent('0:00');
    expect(screen.getByText('Descanso terminado')).toBeOnTheScreen();
  });

  it('con un segundo por delante aún dice «Descanso», no «terminado»', async () => {
    await openSession();
    await saveBenchSet();

    await act(async () => {
      await jest.advanceTimersByTimeAsync(119_000);
    });

    expect(screen.getByTestId('rest-timer-clock')).toHaveTextContent('0:01');
    expect(screen.getByText('Descanso')).toBeOnTheScreen();
    expect(screen.queryByText('Descanso terminado')).toBeNull();
  });

  it('el reloj se lee como «Quedan …» para el lector de pantalla', async () => {
    await openSession();
    await saveBenchSet();

    expect(screen.getByTestId('rest-timer-clock').props.accessibilityLabel).toBe('Quedan 2:00');
  });

  it('un ejercicio con descanso de 0 s no empieza ninguno', async () => {
    routine.activeRoutine.mockResolvedValue({
      ...PLAN,
      days: [
        day('d1', 0, { name: 'Empuje', exercises: [BENCH, { ...DIPS, restSeconds: 0 }] }),
        ...PLAN.days.slice(1),
      ],
    });
    await openSession();
    await nextExercise();
    await fill('e2', 1, { reps: '10' });

    await fireEvent.press(saveButton('e2', 1));

    await waitFor(() => {
      expect(screen.getByTestId('set-saved-e2-1')).toBeOnTheScreen();
    });
    expect(screen.queryByTestId('rest-timer')).toBeNull();
  });

  it('«Sumar 15 s» alarga el descanso', async () => {
    await openSession();
    await saveBenchSet();

    await fireEvent.press(screen.getByRole('button', { name: 'Sumar 15 s' }));

    expect(screen.getByTestId('rest-timer-clock')).toHaveTextContent('2:15');
  });

  it('«Saltar descanso» quita el reloj', async () => {
    await openSession();
    await saveBenchSet();

    await fireEvent.press(screen.getByRole('button', { name: 'Saltar descanso' }));

    expect(screen.queryByTestId('rest-timer')).toBeNull();
  });

  it('una serie de un ejercicio sin descanso no empieza ninguno', async () => {
    await openSession();
    await nextExercise();
    await fill('e2', 1, { reps: '10' });

    await fireEvent.press(saveButton('e2', 1));

    await waitFor(() => {
      expect(screen.getByTestId('set-saved-e2-1')).toBeOnTheScreen();
    });
    expect(screen.queryByTestId('rest-timer')).toBeNull();
  });

  it('guardar otra serie sin descanso no quita el descanso que corre', async () => {
    await openSession();
    await saveBenchSet();
    await nextExercise();
    await fill('e2', 1, { reps: '10' });

    await fireEvent.press(saveButton('e2', 1));

    await waitFor(() => {
      expect(screen.getByTestId('set-saved-e2-1')).toBeOnTheScreen();
    });
    expect(screen.getByTestId('rest-timer-clock')).toHaveTextContent('2:00');
  });

  it('si la serie no se guarda, no empieza el descanso', async () => {
    sessions.saveSet.mockRejectedValueOnce(new AppError('local_storage'));
    await openSession();
    await fill('e1', 1, { reps: '8' });

    await fireEvent.press(saveButton('e1', 1));

    await screen.findByTestId('toast');
    expect(screen.queryByTestId('rest-timer')).toBeNull();
  });
});

describe('cuando el entreno o su día ya no están (T5.4)', () => {
  it('un entreno que no existe lo dice y deja volver a «Hoy»', async () => {
    setUpServer({ log: OPEN_LOG });
    await openDay();

    await testRouter.navigate('/client/workout/session/log-9');

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No encontramos este entreno. Puede que se haya borrado desde otro dispositivo.',
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Volver a Hoy' }));
    await waitFor(() => {
      expect(screen).toHavePathname('/client');
    });
  });

  it('un entreno de un día que ya no está en la rutina lo dice', async () => {
    setUpServer({ log: { ...OPEN_LOG, planDayId: 'd-borrado' } });
    await openDay();

    await testRouter.navigate('/client/workout/session/log-1');

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'El día de este entreno ya no está en tu rutina. Puede que tu profesional la haya cambiado.',
    );
  });

  it('un entreno de un día que ahora no tiene ejercicios lo dice', async () => {
    setUpServer({ log: { ...OPEN_LOG, planDayId: 'd2' } });
    await openDay();

    await testRouter.navigate('/client/workout/session/log-1');

    expect(await screen.findByText('Este día no tiene ejercicios todavía.')).toBeOnTheScreen();
  });

  it('mientras no se sabe la rutina no pinta la sesión: dice que carga', async () => {
    setUpServer({ log: OPEN_LOG });
    routine.activeRoutine.mockReturnValue(new Promise(() => undefined));
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    onboarding.readState.mockResolvedValue({ completed: true, role: 'client' });
    await renderApp('/client');
    await screen.findByText('Cargando tu entreno…');

    await testRouter.navigate('/client/workout/session/log-1');

    await waitFor(() => {
      expect(sessions.read).toHaveBeenCalled();
    });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(100);
    });
    // «Hoy» sigue debajo con su propio aviso de carga: lo que importa es que la sesión no se pinta ni se rompe.
    expect(screen.getAllByText('Cargando tu entreno…').length).toBeGreaterThan(0);
    expect(screen.queryByTestId('workout-session')).toBeNull();
  });

  it('si falla al leer el entreno, enseña el error con «Reintentar»', async () => {
    setUpServer({ log: OPEN_LOG });
    await openDay();
    sessions.read.mockRejectedValueOnce(new AppError('network'));

    await testRouter.navigate('/client/workout/session/log-1');

    expect(await screen.findByRole('alert')).toHaveTextContent(NETWORK_TEXT);
    await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByTestId('workout-session')).toBeOnTheScreen();
  });
});

describe('con escrituras sin enviar (T6.6c)', () => {
  it('un entreno recién empezado que el servidor aún no tiene se ve y se puede continuar, con sus series', async () => {
    pendingWrites.mockResolvedValue(true);
    // La cola lo guarda en el dispositivo; el «servidor» no se entera (sin red o con el envío pendiente).
    sessions.start.mockResolvedValue(undefined);
    sessions.saveSet.mockResolvedValue(undefined);
    await openDay();

    await fireEvent.press(await screen.findByRole('button', { name: 'Empezar entreno' }));

    await screen.findByTestId('workout-session');
    expect(screen.getByText('Ejercicio 1 de 2')).toBeOnTheScreen();
    expect(screen.queryByText(/No encontramos este entreno/)).toBeNull();

    await fill('e1', 1, { reps: '8' });
    await fireEvent.press(saveButton('e1', 1));
    await waitFor(() => {
      expect(screen.getByTestId('set-saved-e1-1')).toBeOnTheScreen();
    });

    await testRouter.back('/client/workout/d1');
    expect(await screen.findByRole('button', { name: 'Continuar entreno' })).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Empezar entreno' })).toBeNull();
  });
});

describe('la tabla de series (ADR 0109)', () => {
  const initial = Dimensions.get('window');
  const withWindow = (width: number, fontScale: number) => {
    Dimensions.set({ window: { ...initial, width, fontScale } });
  };
  const HISTORY: readonly PastWorkout[] = [
    {
      id: 'old',
      localDate: '2026-12-02',
      sets: [
        { routineExerciseId: 'e1', setIndex: 1, reps: 8, weightKg: 57.5 },
        { routineExerciseId: 'e2', setIndex: 1, reps: 12, weightKg: null },
      ],
    },
  ];
  const values = (exerciseId: string, setIndex: number) =>
    ['weight', 'reps', 'rpe'].map(
      (field) => screen.getByTestId(`set-${field}-${exerciseId}-${setIndex}`).props.value,
    );

  beforeEach(() => {
    withWindow(360, 1);
  });
  afterEach(() => {
    Dimensions.set({ window: initial });
  });

  it.each([
    [360, 1.15, true],
    [360, 1.3, false],
    [359, 1, false],
  ])('con %s dp y la letra a %s×, ¿tabla?: %s', async (width, fontScale, table) => {
    withWindow(width, fontScale);
    await openSession();

    // En la ficha los botones llevan texto; en la tabla, el visto.
    expect(within(saveButton('e1', 1)).queryByText('Guardar serie 1') === null).toBe(table);
  });

  it('las columnas se nombran una vez por ejercicio, y no para el lector de pantalla', async () => {
    await openSession();

    for (const title of ['N.º', 'Anterior', 'kg', 'Reps', 'RPE', 'Hecha']) {
      expect(screen.queryByText(title)).toBeNull();
      expect(screen.getAllByText(title, { includeHiddenElements: true })).toHaveLength(2);
    }
    expect(screen.getByTestId('set-weight-e1-2')).toHaveAccessibleName(
      'Carga (kg), serie 2 de Press banca',
    );
    expect(screen.getByTestId('set-reps-e1-2').props.placeholder).toBe('6–8');
  });

  it('la casilla guarda la serie, empieza el descanso y su nombre pasa a decir que está guardada', async () => {
    await openSession();
    await fill('e1', 1, { weight: '72.5', reps: '8' });

    await fireEvent.press(screen.getByRole('button', { name: 'Guardar serie 1 de Press banca' }));

    const done = await screen.findByRole('button', {
      name: 'Serie 1 de Press banca guardada. Borrarla',
    });
    expect(done.props.accessibilityLiveRegion).toBe('polite');
    expect(flat(done.props.style).backgroundColor).toBe(themeFor('light').color.brand.primary);
    expect(sessions.saveSet.mock.calls[0]?.[0]).toMatchObject({ reps: 8, weightKg: 72.5 });
    expect(values('e1', 1)).toEqual(['72,5', '8', '']);
    expect(screen.getByTestId('rest-timer')).toBeOnTheScreen();
    expect(screen.queryByTestId('set-saved-e1-2')).toBeNull();
  });

  it('pulsar una guardada pregunta si borrarla, y solo entonces la borra', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    setUpServer({ log: OPEN_LOG, sets: [set({ weightKg: 72.5 })] });
    await continueSession();

    await fireEvent.press(saveButton('e1', 1));

    expect(alert.mock.calls[0]?.[0]).toBe('¿Borrar la serie 1 de Press banca?');
    expect(sessions.saveSet).not.toHaveBeenCalled();
    expect(sessions.removeSet).not.toHaveBeenCalled();
    await act(async () => {
      alert.mock.calls[0]?.[2]?.[1]?.onPress?.();
    });
    await waitFor(() => {
      expect(screen.queryByTestId('set-saved-e1-1')).toBeNull();
    });
    expect(values('e1', 1)).toEqual(['', '', '']);
  });

  it('al corregirla deja de estar marcada y la casilla guarda los cambios, sin otro descanso', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    setUpServer({ log: OPEN_LOG, sets: [set({ id: 's-1', reps: 8 })] });
    await continueSession();

    await fill('e1', 1, { reps: '9' });
    expect(screen.queryByTestId('set-saved-e1-1')).toBeNull();
    await fireEvent.press(
      screen.getByRole('button', { name: 'Actualizar serie 1 de Press banca' }),
    );

    expect(await screen.findByTestId('set-saved-e1-1')).toBeOnTheScreen();
    expect(sessions.saveSet.mock.calls[0]?.[0]).toMatchObject({ id: 's-1', reps: 9 });
    expect(alert).not.toHaveBeenCalled();
    expect(screen.queryByTestId('rest-timer')).toBeNull();
  });

  it('guardar lo mismo escrito de otra forma la deja marcada', async () => {
    setUpServer({ log: OPEN_LOG, sets: [set({ weightKg: 72.5 })] });
    await continueSession();

    await fill('e1', 1, { weight: '72.50' });
    await fireEvent.press(saveButton('e1', 1));

    expect(await screen.findByTestId('set-saved-e1-1')).toBeOnTheScreen();
    expect(values('e1', 1)[0]).toBe('72,5');
  });

  it('dejar en blanco una guardada y pulsar la casilla también pregunta si borrarla', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    setUpServer({ log: OPEN_LOG, sets: [set({ weightKg: 72.5, rpe: 8 })] });
    await continueSession();

    await fill('e1', 1, { weight: '', reps: '', rpe: '' });
    await fireEvent.press(saveButton('e1', 1));

    expect(alert.mock.calls[0]?.[0]).toBe('¿Borrar la serie 1 de Press banca?');
    expect(screen.queryByText('Escribe las repeticiones que has hecho.')).toBeNull();
  });

  it('los errores salen bajo la fila, y una en blanco sin guardar pide las repeticiones', async () => {
    await openSession();
    await fireEvent.press(saveButton('e1', 2));
    expect(await screen.findByText('Escribe las repeticiones que has hecho.')).toBeOnTheScreen();

    await fill('e1', 1, { weight: '2000', reps: '8,5', rpe: '11' });
    await fireEvent.press(saveButton('e1', 1));

    const row = within(screen.getByTestId('set-row-e1-1'));
    expect(await row.findByText('La carga va de 0 a 1.000 kg.')).toBeOnTheScreen();
    expect(row.getByText('Escribe un número entero de repeticiones.')).toBeOnTheScreen();
    expect(row.getByText('El RPE va de 1 a 10.')).toBeOnTheScreen();
    expect(row.getAllByRole('alert')).toHaveLength(3);
    expect(sessions.saveSet).not.toHaveBeenCalled();
  });

  it('mientras guarda, la casilla espera', async () => {
    const release = holdNextSave();
    await openSession();
    await fill('e1', 1, { reps: '8' });
    await fireEvent.press(saveButton('e1', 1));

    await waitFor(() => {
      expect(saveButton('e1', 1)).toBeDisabled();
    });
    expect(saveButton('e1', 1)).toBeBusy();
    await act(async () => {
      release();
    });
    expect(await screen.findByTestId('set-saved-e1-1')).toBeOnTheScreen();
  });

  it('«Anterior» enseña esa serie de la última vez, y pulsarla la escribe sin guardarla', async () => {
    sessions.recentCompleted.mockResolvedValue([...HISTORY]);
    await openSession();
    await fill('e1', 1, { rpe: '9' });

    const bench = await screen.findByRole('button', {
      name: 'Anterior: 57,5 kg × 8. Usarla en la serie 1 de Press banca',
    });
    expect(bench).toHaveTextContent('57,5 × 8');
    expect(values('e1', 1)).toEqual(['', '', '9']);
    await fireEvent.press(bench);
    expect(values('e1', 1)).toEqual(['57,5', '8', '9']);

    expect(screen.queryByTestId('set-previous-e1-2')).toBeNull();
    await nextExercise();
    const dips = screen.getByTestId('set-previous-e2-1');
    expect(dips).toHaveTextContent('12 reps');
    await fireEvent.press(dips);
    expect(values('e2', 1)).toEqual(['', '12', '']);
    expect(sessions.saveSet).not.toHaveBeenCalled();
  });

  it('con la serie ya guardada, «Anterior» solo informa', async () => {
    sessions.recentCompleted.mockResolvedValue([...HISTORY]);
    setUpServer({ log: OPEN_LOG, sets: [set()] });
    await continueSession();

    expect(await screen.findByTestId('set-previous-e1-1')).toBeDisabled();
  });
});

describe('el descanso, fijo abajo (ADR 0109)', () => {
  const barWidth = () => flat(screen.getByTestId('rest-timer-bar').props.style).width;

  it('va después de la lista, resta y suma 15 s, y la barra dice cuánto queda', async () => {
    await openSession();
    await fill('e1', 1, { reps: '8' });
    await fireEvent.press(saveButton('e1', 1));
    await screen.findByTestId('rest-timer');

    const tree = JSON.stringify(screen.toJSON());
    expect(tree.indexOf('"rest-timer"')).toBeGreaterThan(tree.indexOf('"finish-workout"'));
    expect(barWidth()).toBe('100%');

    for (const _press of [1, 2, 3, 4]) {
      await fireEvent.press(screen.getByRole('button', { name: 'Restar 15 s' }));
    }
    expect(screen.getByTestId('rest-timer-clock')).toHaveTextContent('1:00');
    expect(barWidth()).toBe('50%');
    await fireEvent.press(screen.getByRole('button', { name: 'Sumar 15 s' }));
    expect(screen.getByTestId('rest-timer-clock')).toHaveTextContent('1:15');
  });

  it('terminado, no se puede restar más', async () => {
    await openSession();
    await fill('e1', 1, { reps: '8' });
    await fireEvent.press(saveButton('e1', 1));
    await screen.findByTestId('rest-timer');
    expect(screen.getByTestId('rest-timer-reduce')).toBeEnabled();

    await act(async () => {
      await jest.advanceTimersByTimeAsync(120_000);
    });

    expect(screen.getByTestId('rest-timer-reduce')).toBeDisabled();
    expect(barWidth()).toBe('0%');
  });
});

describe('un ejercicio cada vez (ADR 0110)', () => {
  const initial = Dimensions.get('window');
  const step = () => screen.getByTestId('session-step');
  const visible = (id: string) => screen.queryByTestId(`session-exercise-${id}`) !== null;
  const allSets = (exerciseId: string, count: number) =>
    Array.from({ length: count }, (_unused, position) =>
      set({
        id: `${exerciseId}-${position}`,
        routineExerciseId: exerciseId,
        setIndex: position + 1,
      }),
    );
  const ROW: WorkoutExercise = { ...DIPS, id: 'e3', position: 2, name: 'Remo' };
  const withExercises = (exercises: WorkoutExercise[]) => {
    routine.activeRoutine.mockResolvedValue({
      ...PLAN,
      days: [day('d1', 0, { name: 'Empuje', exercises }), ...PLAN.days.slice(1)],
    });
  };

  afterEach(() => {
    Dimensions.set({ window: initial });
  });

  it('dice por cuál se va y con quién sigue, y al pasar lo anuncia', async () => {
    await openSession();

    expect(step()).toHaveTextContent('Ejercicio 1 de 2');
    expect(step()).toHaveAccessibleName('Ejercicio 1 de 2: Press banca');
    expect(step().props.accessibilityLiveRegion).toBe('polite');
    expect(screen.queryByTestId('session-previous-exercise')).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Siguiente ejercicio: Fondos' }));

    expect([visible('e1'), visible('e2')]).toEqual([false, true]);
    expect(step()).toHaveAccessibleName('Ejercicio 2 de 2: Fondos');
    expect(screen.queryByTestId('session-next-exercise')).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Ejercicio anterior: Press banca' }));
    expect([visible('e1'), visible('e2')]).toEqual([true, false]);
  });

  it('lo escrito sin guardar y las filas añadidas siguen ahí al volver', async () => {
    await openSession();
    await fill('e1', 2, { weight: '70', reps: '8' });
    await fireEvent.press(screen.getByTestId('session-add-set-e1'));

    await nextExercise();
    await fireEvent.press(screen.getByTestId('session-previous-exercise'));

    expect(screen.getByTestId('set-weight-e1-2').props.value).toBe('70');
    expect(screen.getByTestId('set-reps-e1-2').props.value).toBe('8');
    expect(screen.getByTestId('set-row-e1-5')).toBeOnTheScreen();
    expect(sessions.saveSet).not.toHaveBeenCalled();
  });

  it('el descanso sigue al pasar de ejercicio', async () => {
    await openSession();
    await fill('e1', 1, { reps: '8' });
    await fireEvent.press(saveButton('e1', 1));
    await screen.findByTestId('rest-timer');

    await nextExercise();

    expect(screen.getByTestId('rest-timer-clock')).toHaveTextContent('2:00');
  });

  it.each([
    ['a medias', [set()], 'e1'],
    ['con el primero hecho', allSets('e1', 4), 'e2'],
    ['con un hueco antes', allSets('e2', 3), 'e1'],
    ['con todo hecho', [...allSets('e1', 4), ...allSets('e2', 3)], 'e2'],
  ])('al continuar %s se abre por donde toca', async (_case, sets, expected) => {
    setUpServer({ log: OPEN_LOG, sets });
    await continueSession();

    expect(visible(expected)).toBe(true);
  });

  it('completar un ejercicio no cambia de pantalla solo', async () => {
    setUpServer({ log: OPEN_LOG, sets: allSets('e1', 3) });
    await continueSession();
    await fill('e1', 4, { reps: '8' });
    await fireEvent.press(saveButton('e1', 4));
    await screen.findByTestId('set-saved-e1-4');

    expect(visible('e1')).toBe(true);
  });

  it('con un solo ejercicio no hay a dónde pasar', async () => {
    setUpServer({ log: OPEN_LOG });
    withExercises([BENCH]);
    await continueSession('Empuje, 1 ejercicio');

    expect(step()).toHaveTextContent('Ejercicio 1 de 1');
    for (const id of ['session-next-exercise', 'session-previous-exercise', 'session-steps']) {
      expect(screen.queryByTestId(id, { includeHiddenElements: true })).toBeNull();
    }
  });

  it('terminar y descartar se pueden desde cualquiera, y solo en el último es lo principal', async () => {
    setUpServer({ log: OPEN_LOG, sets: [set()] });
    await continueSession();
    const { brand } = themeFor('light').color;
    const background = () =>
      flat(screen.getByTestId('finish-workout-button').props.style).backgroundColor;

    expect(screen.getByTestId('finish-workout-button')).toBeEnabled();
    expect(screen.getByTestId('discard-workout-button')).toBeEnabled();
    expect(background()).toBe('transparent');

    await nextExercise();
    expect(background()).toBe(brand.primary);
  });

  it.each([
    ['normal, fijos bajo la lista', 1, true],
    ['grande, al final del contenido', 2, false],
  ])('los botones de pasar, con la letra %s', async (_case, fontScale, fixed) => {
    Dimensions.set({ window: { ...initial, width: 360, fontScale } });
    setUpServer({ log: OPEN_LOG, sets: allSets('e1', 4) });
    withExercises([BENCH, DIPS, ROW]);
    await continueSession('Empuje, 3 ejercicios');

    const inScroll = within(screen.getByTestId('workout-session-scroll'));
    expect(step()).toHaveTextContent('Ejercicio 2 de 3');
    for (const id of ['session-next-exercise', 'session-previous-exercise']) {
      expect(screen.getByTestId(id)).toBeOnTheScreen();
      expect(inScroll.queryByTestId(id) === null).toBe(fixed);
    }
    // En compacto volver es un icono; su nombre lo dice igual.
    expect(screen.queryByText('Ejercicio anterior') === null).toBe(fixed);
    expect(screen.getByTestId('session-previous-exercise')).toHaveAccessibleName(
      'Ejercicio anterior: Press banca',
    );
  });
});

describe('el tiempo de entreno (ADR 0110)', () => {
  const elapsed = () => screen.getByTestId('session-elapsed');

  it('cuenta desde que se empezó, también lo que pasó con la pantalla cerrada', async () => {
    setUpServer({
      log: { ...OPEN_LOG, startedAt: new Date(NOW.getTime() - 3_540_000).toISOString() },
    });
    await continueSession();

    const before = elapsed().props.children as string;
    expect(before).toMatch(/^59:0\d$/);
    expect(elapsed()).toHaveAccessibleName(`Tiempo de entreno: ${before}`);
    expect(elapsed().props.accessibilityRole).toBe('timer');
    expect(elapsed().props.accessibilityLiveRegion).toBeUndefined();

    await act(async () => {
      await jest.advanceTimersByTimeAsync(61_000);
    });
    expect(elapsed()).toHaveTextContent(/^1:00:0\d$/);
  });

  it('sin hora de inicio no se enseña', async () => {
    setUpServer({ log: { ...OPEN_LOG, startedAt: null } });
    await continueSession();

    expect(screen.queryByTestId('session-elapsed')).toBeNull();
  });
});
