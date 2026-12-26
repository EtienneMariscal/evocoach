import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { Alert } from 'react-native';

import { testRouter } from 'expo-router/testing-library';

import '@/core/i18n';
import { AppError } from '@/core/errors';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useRecoveryStore } from '@/features/auth/hooks/recovery-store';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';
import { clientsRepository } from '@/features/clients/data/clients-repository';
import { useToastStore } from '@/features/feedback/hooks/toast-store';
import { exercisesRepository } from '@/features/library/data/exercises-repository';
import type { Exercise } from '@/features/library/domain/exercise';
import { onboardingRepository } from '@/features/onboarding/data/onboarding-repository';
import { plansRepository } from '@/features/plans/data/plans-repository';
import { structureRepository } from '@/features/plans/data/structure-repository';
import { NO_TARGETS } from '@/features/plans/domain/diet-targets';
import type {
  PlanDay,
  PlanStructure,
  RoutineExercise,
} from '@/features/plans/domain/plan-structure';
import { renderApp } from '@/testing/render-app';
import { mockNativeSettings } from '@/ui/test-utils';

jest.mock('@/features/plans/data/plans-repository', () => ({
  plansRepository: { list: jest.fn(), create: jest.fn() },
}));
jest.mock('@/features/plans/data/structure-repository', () => ({
  structureRepository: {
    read: jest.fn(),
    addDay: jest.fn(),
    addExercise: jest.fn(),
    updateExercise: jest.fn(),
    removeExercise: jest.fn(),
    reorderExercises: jest.fn(),
    duplicateExercise: jest.fn(),
    reorderDays: jest.fn(),
    duplicateDay: jest.fn(),
    deleteDay: jest.fn(),
    updateDay: jest.fn(),
  },
}));
jest.mock('@/features/library/data/exercises-repository', () => ({
  exercisesRepository: { search: jest.fn(), get: jest.fn(), create: jest.fn(), update: jest.fn() },
}));
jest.mock('@/features/onboarding/data/onboarding-repository', () => ({
  onboardingRepository: {
    readState: jest.fn(),
    previewInvitation: jest.fn(),
    completeOnboarding: jest.fn(),
    recordConsent: jest.fn(),
  },
}));
jest.mock('@/features/clients/data/clients-repository', () => ({
  CLIENT_LIST_LIMIT: 500,
  clientsRepository: { list: jest.fn(), get: jest.fn() },
}));

const plans = jest.mocked(plansRepository);
const structure = jest.mocked(structureRepository);
const library = jest.mocked(exercisesRepository);
const clients = jest.mocked(clientsRepository);
const onboarding = jest.mocked(onboardingRepository);

const NETWORK_TEXT = 'No hay conexión. Comprueba tu red e inténtalo de nuevo.';
const CONFLICT_TEXT = 'Esto ya ha cambiado. Actualiza e inténtalo de nuevo.';

const BENCH: Exercise = {
  id: 'x1',
  name: 'Press banca',
  muscleGroup: 'Pecho',
  equipment: 'Barra',
  instructions: null,
  videoUrl: null,
  source: 'seed',
  isOwn: false,
};
const CUSTOM: Exercise = {
  id: 'x2',
  name: 'Remo propio',
  muscleGroup: null,
  equipment: 'Mancuernas',
  instructions: null,
  videoUrl: null,
  source: 'custom',
  isOwn: true,
};

const EXERCISE_STAMP = '2026-12-04T10:00:00.111111+00:00';
const DAY_STAMP = '2026-12-04T10:00:00.333333+00:00';
/** La marca que deja otro dispositivo al guardar antes (T4.14). */
const NEWER_STAMP = '2026-12-04T10:05:00.444444+00:00';

const exercise = (
  overrides: Partial<RoutineExercise> & Pick<RoutineExercise, 'id'>,
): RoutineExercise => ({
  position: 0,
  exerciseId: 'x1',
  exerciseName: 'Press banca',
  sets: 4,
  repsMin: 8,
  repsMax: 12,
  restSeconds: 90,
  targetRpe: 7.5,
  notes: 'Controla la bajada',
  updatedAt: EXERCISE_STAMP,
  ...overrides,
});

const PRESS = exercise({ id: 'e1' });
const SQUAT = exercise({
  id: 'e2',
  position: 1,
  exerciseName: 'Sentadilla',
  sets: 3,
  repsMin: 5,
  repsMax: 5,
  restSeconds: null,
  targetRpe: null,
  notes: null,
});

const day = (
  id: string,
  position: number,
  name: string | null,
  exercises: readonly RoutineExercise[] = [],
): PlanDay => ({ id, position, name, weekdays: [], meals: [], exercises, updatedAt: DAY_STAMP });

function plan(
  days: readonly PlanDay[] = [day('d1', 0, 'Lunes', [PRESS, SQUAT]), day('d2', 1, null)],
  status: PlanStructure['plan']['status'] = 'draft',
): PlanStructure {
  return {
    plan: {
      id: 'p1',
      kind: 'routine',
      name: 'Fuerza',
      status,
      clientId: 'cli-1',
      updatedAt: '2026-12-04T10:00:00Z',
    },
    targets: NO_TARGETS,
    days,
  };
}

async function openPlan() {
  useSessionStore.getState().applySession(fakeAuthSession('pro-1'));
  onboarding.readState.mockResolvedValue({ completed: true, role: 'professional' });
  await renderApp('/professional');
  await waitFor(() => {
    expect(screen).toHavePathname('/professional');
  });
  // Un enlace en frío a una ruta de la zona pierde el destino (ADR 0017): se entra primero y se navega después.
  await testRouter.navigate('/professional/plan/p1');
}

/** Abre el selector desde el botón «Añadir ejercicio» del lunes. */
async function openPicker() {
  await openPlan();
  await fireEvent.press(await screen.findByRole('button', { name: 'Añadir ejercicio a Lunes' }));
}

/** Elige un ejercicio del selector y llega al paso de las series y repeticiones. */
async function pick(exerciseId: string) {
  await fireEvent.press(await screen.findByTestId(`exercise-${exerciseId}`));
  await screen.findByTestId('picked-exercise');
}

const SAVE_BENCH = 'Añadir Press banca al día';

/** Los botones que `Alert.alert` recibió en su última llamada. */
function alertButtons(alert: jest.SpyInstance) {
  const buttons = alert.mock.calls.at(-1)?.[2];
  if (!Array.isArray(buttons)) {
    throw new Error('No se abrió ninguna confirmación.');
  }
  return buttons as { text: string; style?: string; onPress?: () => void }[];
}

async function confirmDelete(alert: jest.SpyInstance) {
  await act(async () => {
    alertButtons(alert)
      .find((button) => button.style === 'destructive')
      ?.onPress?.();
  });
}

/** Una escritura que no termina hasta que se llame a `resolve`: para ver el estado «en curso». */
function deferred() {
  let resolve: () => void = () => undefined;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve: () => resolve() };
}

beforeEach(() => {
  mockNativeSettings();
  plans.list.mockReset().mockResolvedValue([]);
  structure.read.mockReset().mockResolvedValue(plan());
  for (const write of [
    structure.addDay,
    structure.addExercise,
    structure.updateExercise,
    structure.removeExercise,
    structure.reorderExercises,
    structure.duplicateExercise,
    structure.reorderDays,
    structure.duplicateDay,
    structure.deleteDay,
    structure.updateDay,
  ]) {
    write.mockReset().mockResolvedValue(undefined);
  }
  library.search.mockReset().mockResolvedValue([BENCH, CUSTOM]);
  clients.list.mockReset().mockResolvedValue([]);
  clients.get.mockReset().mockResolvedValue(null);
  onboarding.readState.mockReset();
  useSessionStore.setState(LOADING_SESSION);
  useRecoveryStore.setState({ pending: false });
  useToastStore.setState({ toast: null });
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('los días y los ejercicios de una rutina (T4.12)', () => {
  it('cada día enseña sus ejercicios con series, repeticiones, descanso, RPE y nota', async () => {
    await openPlan();

    const press = await screen.findByTestId('exercise-row-e1');
    expect(within(press).getByText('Press banca')).toBeOnTheScreen();
    expect(within(press).getByText('4 series de 8–12 reps')).toBeOnTheScreen();
    expect(within(press).getByText('Descanso 90 s')).toBeOnTheScreen();
    expect(within(press).getByText('RPE 7,5')).toBeOnTheScreen();
    expect(within(press).getByText('Controla la bajada')).toBeOnTheScreen();
  });

  it('repeticiones fijas se leen «10», no «10–10»; con una sola serie, «1 serie»; sin descanso, RPE ni nota no enseña esas líneas', async () => {
    structure.read.mockResolvedValue(
      plan([
        day('d1', 0, 'Lunes', [exercise({ id: 'e9', sets: 1, repsMin: 10, repsMax: 10 }), SQUAT]),
      ]),
    );

    await openPlan();

    expect(await screen.findByText('1 serie de 10 reps')).toBeOnTheScreen();
    const squat = screen.getByTestId('exercise-row-e2');
    expect(within(squat).getByText('3 series de 5 reps')).toBeOnTheScreen();
    expect(within(squat).queryByText(/^Descanso/)).toBeNull();
    expect(within(squat).queryByText(/^RPE/)).toBeNull();
    // Sin descanso ni RPE no queda ni la caja de esa línea (con el `gap` de la fila serían unos puntos de aire de más):
    // el nombre, las series y repeticiones, y los botones.
    expect(squat.children).toHaveLength(3);
  });

  it('con solo el descanso o solo el RPE enseña únicamente ese dato, y sin nota no deja una línea vacía', async () => {
    structure.read.mockResolvedValue(
      plan([
        day('d1', 0, 'Lunes', [
          exercise({ id: 'e1', restSeconds: 60, targetRpe: null, notes: null }),
          exercise({ id: 'e5', position: 1, restSeconds: null, targetRpe: 8, notes: null }),
          SQUAT,
        ]),
      ]),
    );

    await openPlan();

    const onlyRest = await screen.findByTestId('exercise-row-e1');
    expect(within(onlyRest).getByText('Descanso 60 s')).toBeOnTheScreen();
    expect(within(onlyRest).queryByText(/^RPE/)).toBeNull();
    const onlyRpe = screen.getByTestId('exercise-row-e5');
    expect(within(onlyRpe).getByText('RPE 8')).toBeOnTheScreen();
    expect(within(onlyRpe).queryByText(/^Descanso/)).toBeNull();
    // Nombre, series y repeticiones, y los botones: sin ninguna línea de nota vacía entre medias (gap).
    for (const row of [onlyRest, onlyRpe]) {
      expect(within(row).queryByText('')).toBeNull();
    }
  });

  it('un descanso de 0 s se enseña (no es «sin descanso») y un RPE entero no lleva decimales', async () => {
    structure.read.mockResolvedValue(
      plan([day('d1', 0, 'Lunes', [exercise({ id: 'e1', restSeconds: 0, targetRpe: 9 })])]),
    );

    await openPlan();

    expect(await screen.findByText('Descanso 0 s')).toBeOnTheScreen();
    expect(screen.getByText('RPE 9')).toBeOnTheScreen();
  });

  it('los ejercicios salen en el orden en que llegan de la lectura (ya ordenados por posición)', async () => {
    await openPlan();

    await screen.findByTestId('day-d1');
    const names = within(screen.getByTestId('day-d1'))
      .getAllByTestId(/^exercise-row-/)
      .map((node) => String(node.props.testID));
    expect(names).toEqual(['exercise-row-e1', 'exercise-row-e2']);
  });

  it('un día sin ejercicios lo dice, y sin nombre se llama «Día N» por su lugar en la lista', async () => {
    await openPlan();
    expect(
      within(await screen.findByTestId('day-d2')).getByText('Sin ejercicios todavía.'),
    ).toBeOnTheScreen();
    expect(within(screen.getByTestId('day-d2')).getByText('Día 2')).toBeOnTheScreen();
  });

  it('una rutina sin días dice que faltan', async () => {
    structure.read.mockResolvedValue(plan([]));

    await openPlan();

    expect(
      await screen.findByText(
        'Todavía no hay días. Añade el primero para empezar a montar los ejercicios.',
      ),
    ).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Añadir día' })).toBeOnTheScreen();
  });

  it('añade un día con su nombre al final del plan (como en una dieta)', async () => {
    await openPlan();
    await screen.findByTestId('day-d1');

    await fireEvent.changeText(screen.getByTestId('day-name'), 'Pierna');
    await fireEvent.press(screen.getByRole('button', { name: 'Añadir día' }));

    await waitFor(() => {
      expect(structure.addDay).toHaveBeenCalledWith('p1', { name: 'Pierna' });
    });
  });

  it('un plan archivado solo se lee: enseña los ejercicios, sin añadir, editar, quitar ni opciones', async () => {
    structure.read.mockResolvedValue(
      plan([day('d1', 0, 'Lunes', [PRESS]), day('d2', 1, null)], 'archived'),
    );

    await openPlan();

    expect(await screen.findByTestId('exercise-row-e1')).toBeOnTheScreen();
    expect(screen.queryByTestId('add-exercise-d1')).toBeNull();
    expect(screen.queryByTestId('change-exercise-e1')).toBeNull();
    expect(screen.queryByTestId('remove-exercise-e1')).toBeNull();
    expect(screen.queryByTestId('day-options-d1')).toBeNull();
    expect(screen.queryByTestId('add-day-form')).toBeNull();
  });
});

describe('opciones de un día de rutina (T4.11 en una rutina)', () => {
  it('borrar un día dice cuántos ejercicios se lleva (en singular y en plural) y lo borra al confirmar', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    await openPlan();
    await fireEvent.press(await screen.findByTestId('day-options-d1'));

    await fireEvent.press(screen.getByRole('button', { name: 'Borrar Lunes' }));

    expect(alert.mock.calls.at(-1)?.[1]).toBe(
      'Se borrará «Lunes» con sus 2 ejercicios. No se puede deshacer.',
    );
    await confirmDelete(alert);
    await waitFor(() => {
      expect(structure.deleteDay).toHaveBeenCalledWith('d1');
    });
  });

  it('con un solo ejercicio dice «su ejercicio» y sin ninguno, solo el nombre', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    structure.read.mockResolvedValue(
      plan([day('d1', 0, 'Lunes', [PRESS]), day('d2', 1, 'Martes')]),
    );
    await openPlan();

    await fireEvent.press(await screen.findByTestId('day-options-d1'));
    await fireEvent.press(screen.getByRole('button', { name: 'Borrar Lunes' }));
    expect(alert.mock.calls.at(-1)?.[1]).toBe(
      'Se borrará «Lunes» con su ejercicio. No se puede deshacer.',
    );

    await fireEvent.press(screen.getByTestId('day-options-d2'));
    await fireEvent.press(screen.getByRole('button', { name: 'Borrar Martes' }));
    expect(alert.mock.calls.at(-1)?.[1]).toBe('Se borrará «Martes». No se puede deshacer.');
  });

  it('duplicar, mover y renombrar un día usan las mismas operaciones que en una dieta', async () => {
    await openPlan();
    await fireEvent.press(await screen.findByTestId('day-options-d1'));

    await fireEvent.press(screen.getByRole('button', { name: 'Duplicar Lunes' }));
    await waitFor(() => {
      expect(structure.duplicateDay).toHaveBeenCalledWith('d1');
    });

    await fireEvent.press(screen.getByTestId('day-options-d1'));
    await fireEvent.press(screen.getByRole('button', { name: 'Bajar Lunes' }));
    await waitFor(() => {
      expect(structure.reorderDays).toHaveBeenCalledWith('p1', ['d2', 'd1']);
    });

    await fireEvent.press(screen.getByRole('button', { name: 'Editar Lunes' }));
    await fireEvent.changeText(screen.getByTestId('edit-day-name-d1'), 'Pecho y tríceps');
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar los cambios de Lunes' }));
    await waitFor(() => {
      expect(structure.updateDay).toHaveBeenCalledWith(
        'd1',
        { name: 'Pecho y tríceps', weekdays: [] },
        DAY_STAMP,
      );
    });
  });
});

describe('días de la semana de una rutina (ADR 0089)', () => {
  it('se eligen al editar el día, y la pista dice qué pasa si no se elige ninguno', async () => {
    await openPlan();
    await fireEvent.press(await screen.findByTestId('day-options-d1'));
    await fireEvent.press(screen.getByRole('button', { name: 'Editar Lunes' }));

    expect(
      screen.getByText(
        'Los días en que toca este entreno. Si no eliges ninguno en todo el plan, el cliente elige qué entreno hace cada día.',
      ),
    ).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Lunes' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar los cambios de Lunes' }));
    await waitFor(() => {
      expect(structure.updateDay).toHaveBeenCalledWith(
        'd1',
        { name: 'Lunes', weekdays: [1] },
        DAY_STAMP,
      );
    });
  });

  it('cada día enseña los suyos, y el que se queda sin ninguno avisa', async () => {
    structure.read.mockResolvedValue(
      plan([{ ...day('d1', 0, 'Pecho'), weekdays: [1, 4] }, day('d2', 1, null)]),
    );
    await openPlan();

    expect(await screen.findByTestId('day-schedule-d1')).toHaveTextContent(
      'Días de la semana: Lunes, Jueves',
    );
    expect(screen.getByTestId('day-schedule-d2')).toHaveTextContent(
      'Al cliente no le saldrá este día: otros días del plan tienen día de la semana y este no.',
    );
  });
});

describe('añadir un ejercicio a un día (T4.12)', () => {
  it('«Añadir ejercicio» dice a qué día y abre el selector de ese día', async () => {
    await openPicker();

    await waitFor(() => {
      expect(screen).toHavePathname('/professional/plan/p1/add-exercise');
    });
    expect(screen).toHaveSearchParams({ id: 'p1', day: 'd1' });
    expect(await screen.findByText('Elige un ejercicio')).toBeOnTheScreen();
    const row = await screen.findByTestId('exercise-x1');
    expect(row.props.accessibilityHint).toBe('Toca para elegir este ejercicio.');
    // Una fila de un ejercicio propio lo dice; la del catálogo, no.
    expect(screen.getByTestId('exercise-x2').props.accessibilityLabel).toContain(
      'Ejercicio propio.',
    );
    expect(row.props.accessibilityLabel).toBe('Press banca, Pecho · Barra.');
  });

  it('elegir el ejercicio enseña su nombre y grupo y el formulario con 3 series de 8 a 12 de partida', async () => {
    await openPicker();

    await pick('x1');

    const picked = screen.getByTestId('picked-exercise');
    expect(within(picked).getByText('Press banca')).toBeOnTheScreen();
    expect(within(picked).getByText('Pecho · Barra')).toBeOnTheScreen();
    expect(screen.getByTestId('exercise-form-sets')).toHaveDisplayValue('3');
    expect(screen.getByTestId('exercise-form-reps-min')).toHaveDisplayValue('8');
    expect(screen.getByTestId('exercise-form-reps-max')).toHaveDisplayValue('12');
    expect(screen.getByTestId('exercise-form-rest')).toHaveDisplayValue('');
    expect(screen.getByTestId('exercise-form-rpe')).toHaveDisplayValue('');
    expect(screen.getByTestId('exercise-form-notes')).toHaveDisplayValue('');
  });

  it('cada campo lleva su etiqueta y su teclado (cifras en los enteros, decimal en el RPE) y la nota admite varias líneas', async () => {
    await openPicker();

    await pick('x1');

    expect(screen.getByLabelText('Series')).toHaveProp('inputMode', 'numeric');
    expect(screen.getByLabelText('Repeticiones (mínimo)')).toHaveProp('inputMode', 'numeric');
    expect(screen.getByLabelText('Repeticiones (máximo)')).toHaveProp('inputMode', 'numeric');
    expect(screen.getByLabelText('Descanso (s)')).toHaveProp('inputMode', 'numeric');
    expect(screen.getByLabelText('RPE objetivo')).toHaveProp('inputMode', 'decimal');
    expect(screen.getByLabelText('Notas')).toHaveProp('multiline', true);
    expect(screen.getByLabelText('Series')).not.toHaveProp('multiline', true);
  });

  it('un ejercicio sin grupo muestra solo su material', async () => {
    await openPicker();

    await pick('x2');

    expect(within(screen.getByTestId('picked-exercise')).getByText('Mancuernas')).toBeOnTheScreen();
  });

  it('guarda con lo de partida, vuelve al plan y enseña el ejercicio que devuelve la lectura', async () => {
    await openPicker();
    await pick('x1');
    structure.read.mockResolvedValue(
      plan([
        day('d1', 0, 'Lunes', [
          PRESS,
          SQUAT,
          exercise({
            id: 'e3',
            position: 2,
            notes: null,
            restSeconds: null,
            targetRpe: null,
            sets: 3,
          }),
        ]),
        day('d2', 1, null),
      ]),
    );

    await fireEvent.press(screen.getByRole('button', { name: SAVE_BENCH }));

    await waitFor(() => {
      expect(structure.addExercise).toHaveBeenCalledWith('d1', {
        exerciseId: 'x1',
        sets: 3,
        repsMin: 8,
        repsMax: 12,
        restSeconds: null,
        targetRpe: null,
        notes: null,
      });
    });
    await waitFor(() => {
      expect(screen).toHavePathname('/professional/plan/p1');
    });
    expect(await screen.findByTestId('exercise-row-e3')).toBeOnTheScreen();
    expect(structure.addExercise).toHaveBeenCalledTimes(1);
  });

  it('guarda todos los campos: series, repeticiones, descanso en segundos, RPE con coma y nota', async () => {
    await openPicker();
    await pick('x1');

    await fireEvent.changeText(screen.getByTestId('exercise-form-sets'), '5');
    await fireEvent.changeText(screen.getByTestId('exercise-form-reps-min'), '6');
    await fireEvent.changeText(screen.getByTestId('exercise-form-reps-max'), '8');
    await fireEvent.changeText(screen.getByTestId('exercise-form-rest'), '120');
    await fireEvent.changeText(screen.getByTestId('exercise-form-rpe'), '7,5');
    await fireEvent.changeText(screen.getByTestId('exercise-form-notes'), '  Pausa abajo  ');
    await fireEvent.press(screen.getByRole('button', { name: SAVE_BENCH }));

    await waitFor(() => {
      expect(structure.addExercise).toHaveBeenCalledWith('d1', {
        exerciseId: 'x1',
        sets: 5,
        repsMin: 6,
        repsMax: 8,
        restSeconds: 120,
        targetRpe: 7.5,
        notes: 'Pausa abajo',
      });
    });
  });

  it('con el máximo de repeticiones vacío guarda las mismas repeticiones que el mínimo', async () => {
    await openPicker();
    await pick('x1');

    await fireEvent.changeText(screen.getByTestId('exercise-form-reps-min'), '10');
    await fireEvent.changeText(screen.getByTestId('exercise-form-reps-max'), '');
    await fireEvent.press(screen.getByRole('button', { name: SAVE_BENCH }));

    await waitFor(() => {
      expect(structure.addExercise).toHaveBeenCalledWith(
        'd1',
        expect.objectContaining({ repsMin: 10, repsMax: 10 }),
      );
    });
  });

  it('un máximo de repeticiones menor que el mínimo avisa en el campo del máximo y no guarda', async () => {
    await openPicker();
    await pick('x1');

    await fireEvent.changeText(screen.getByTestId('exercise-form-reps-min'), '12');
    await fireEvent.changeText(screen.getByTestId('exercise-form-reps-max'), '8');
    await fireEvent.press(screen.getByRole('button', { name: SAVE_BENCH }));

    expect(
      await screen.findByText('El máximo de repeticiones no puede ser menor que el mínimo.'),
    ).toBeOnTheScreen();
    expect(structure.addExercise).not.toHaveBeenCalled();
    // Corregirlo y volver a enviar guarda.
    await fireEvent.changeText(screen.getByTestId('exercise-form-reps-max'), '15');
    await fireEvent.press(screen.getByRole('button', { name: SAVE_BENCH }));
    await waitFor(() => {
      expect(structure.addExercise).toHaveBeenCalledWith(
        'd1',
        expect.objectContaining({ repsMin: 12, repsMax: 15 }),
      );
    });
  });

  it.each([
    ['sets', '', 'Escribe el número de series.'],
    ['sets', '3,5', 'Escribe un número entero de series, por ejemplo 3.'],
    ['sets', '0', 'Las series deben estar entre 1 y 20.'],
    ['sets', '21', 'Las series deben estar entre 1 y 20.'],
    ['reps-min', '', 'Escribe las repeticiones, por ejemplo 10.'],
    ['reps-min', 'diez', 'Escribe un número entero de repeticiones, por ejemplo 10.'],
    ['reps-min', '0', 'Las repeticiones deben estar entre 1 y 100.'],
    ['reps-max', '101', 'Las repeticiones deben estar entre 1 y 100.'],
    ['rest', '1:30', 'Escribe los segundos como número entero, por ejemplo 90.'],
    ['rest', '3601', 'El descanso debe estar entre 0 y 3600 segundos.'],
    ['rpe', 'alto', 'Escribe un número, por ejemplo 7 o 7,5.'],
    ['rpe', '11', 'El RPE debe estar entre 1 y 10.'],
  ])('el campo «%s» con «%s» avisa y no guarda', async (field, value, message) => {
    await openPicker();
    await pick('x1');

    await fireEvent.changeText(screen.getByTestId(`exercise-form-${field}`), value);
    await fireEvent.press(screen.getByRole('button', { name: SAVE_BENCH }));

    expect(await screen.findByText(message)).toBeOnTheScreen();
    expect(structure.addExercise).not.toHaveBeenCalled();
  });

  it('la nota no admite más de 500 caracteres al escribir', async () => {
    await openPicker();
    await pick('x1');

    expect(screen.getByTestId('exercise-form-notes').props.maxLength).toBe(500);
  });

  it('«Elegir otro ejercicio» vuelve al selector sin guardar nada', async () => {
    await openPicker();
    await pick('x2');

    await fireEvent.press(screen.getByRole('button', { name: 'Elegir otro ejercicio' }));

    expect(await screen.findByText('Elige un ejercicio')).toBeOnTheScreen();
    expect(screen.queryByTestId('picked-exercise')).toBeNull();
    expect(structure.addExercise).not.toHaveBeenCalled();
  });

  it('mientras se guarda el botón aparece ocupado', async () => {
    const pending = deferred();
    structure.addExercise.mockReturnValue(pending.promise);
    await openPicker();
    await pick('x1');

    await fireEvent.press(screen.getByRole('button', { name: SAVE_BENCH }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: SAVE_BENCH })).toBeBusy();
    });
    await act(async () => {
      pending.resolve();
    });
  });

  it('si el servidor falla avisa con «Reintentar», se queda en el formulario y reintenta con lo mismo', async () => {
    structure.addExercise.mockRejectedValueOnce(new AppError('network'));
    await openPicker();
    await pick('x2');
    await fireEvent.changeText(screen.getByTestId('exercise-form-sets'), '4');

    await fireEvent.press(screen.getByRole('button', { name: 'Añadir Remo propio al día' }));

    expect(await screen.findByText(NETWORK_TEXT)).toBeOnTheScreen();
    expect(screen).toHavePathname('/professional/plan/p1/add-exercise');
    expect(screen.getByTestId('exercise-form-sets')).toHaveDisplayValue('4');
    await fireEvent.press(
      within(screen.getByTestId('toast')).getByRole('button', { name: 'Reintentar' }),
    );

    await waitFor(() => {
      expect(structure.addExercise).toHaveBeenCalledTimes(2);
    });
    expect(structure.addExercise).toHaveBeenLastCalledWith(
      'd1',
      expect.objectContaining({ exerciseId: 'x2', sets: 4 }),
    );
  });
});

describe('editar y quitar un ejercicio (T4.12)', () => {
  async function openEdit(rowId = 'e1', name = 'Press banca') {
    await openPlan();
    await fireEvent.press(await screen.findByRole('button', { name: `Editar ${name}` }));
    return screen.getByTestId(`edit-exercise-${rowId}`);
  }

  it('«Editar» abre el formulario con lo guardado (el RPE con coma) y guarda los cambios en ese ejercicio', async () => {
    const form = await openEdit();

    expect(within(form).getByTestId('edit-exercise-e1-sets')).toHaveDisplayValue('4');
    expect(within(form).getByTestId('edit-exercise-e1-reps-min')).toHaveDisplayValue('8');
    expect(within(form).getByTestId('edit-exercise-e1-reps-max')).toHaveDisplayValue('12');
    expect(within(form).getByTestId('edit-exercise-e1-rest')).toHaveDisplayValue('90');
    expect(within(form).getByTestId('edit-exercise-e1-rpe')).toHaveDisplayValue('7,5');
    expect(within(form).getByTestId('edit-exercise-e1-notes')).toHaveDisplayValue(
      'Controla la bajada',
    );
    structure.read.mockResolvedValue(
      plan([day('d1', 0, 'Lunes', [exercise({ id: 'e1', sets: 5, notes: null }), SQUAT])]),
    );
    await fireEvent.changeText(within(form).getByTestId('edit-exercise-e1-sets'), '5');
    await fireEvent.changeText(within(form).getByTestId('edit-exercise-e1-notes'), '');
    await fireEvent.press(
      screen.getByRole('button', { name: 'Guardar los cambios de Press banca' }),
    );

    await waitFor(() => {
      expect(structure.updateExercise).toHaveBeenCalledWith(
        'e1',
        { sets: 5, repsMin: 8, repsMax: 12, restSeconds: 90, targetRpe: 7.5, notes: null },
        EXERCISE_STAMP,
      );
    });
    // Se cierra el formulario y se ve lo que devuelve la lectura.
    expect(await screen.findByText('5 series de 8–12 reps')).toBeOnTheScreen();
    expect(screen.queryByTestId('edit-exercise-e1')).toBeNull();
    // Solo se tocó ese ejercicio.
    expect(structure.updateExercise).toHaveBeenCalledTimes(1);
  });

  it('un ejercicio de repeticiones fijas se edita con el mismo número en mínimo y máximo', async () => {
    const form = await openEdit('e2', 'Sentadilla');

    expect(within(form).getByTestId('edit-exercise-e2-reps-min')).toHaveDisplayValue('5');
    expect(within(form).getByTestId('edit-exercise-e2-reps-max')).toHaveDisplayValue('5');
    expect(within(form).getByTestId('edit-exercise-e2-rest')).toHaveDisplayValue('');
    expect(within(form).getByTestId('edit-exercise-e2-rpe')).toHaveDisplayValue('');
  });

  it('un máximo menor que el mínimo avisa y no guarda; «Cancelar» cierra sin guardar', async () => {
    const form = await openEdit();

    await fireEvent.changeText(within(form).getByTestId('edit-exercise-e1-reps-max'), '6');
    await fireEvent.press(
      screen.getByRole('button', { name: 'Guardar los cambios de Press banca' }),
    );

    expect(
      await screen.findByText('El máximo de repeticiones no puede ser menor que el mínimo.'),
    ).toBeOnTheScreen();
    expect(structure.updateExercise).not.toHaveBeenCalled();
    await fireEvent.press(within(form).getByRole('button', { name: 'Cancelar' }));
    await waitFor(() => {
      expect(screen.queryByTestId('edit-exercise-e1')).toBeNull();
    });
    expect(structure.updateExercise).not.toHaveBeenCalled();
  });

  it('se pueden editar dos ejercicios a la vez, cada uno con su formulario', async () => {
    await openPlan();
    await fireEvent.press(await screen.findByRole('button', { name: 'Editar Press banca' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Editar Sentadilla' }));

    expect(screen.getByTestId('edit-exercise-e1')).toBeOnTheScreen();
    expect(screen.getByTestId('edit-exercise-e2')).toBeOnTheScreen();
    expect(screen.getByTestId('edit-exercise-e1-sets')).toHaveDisplayValue('4');
    expect(screen.getByTestId('edit-exercise-e2-sets')).toHaveDisplayValue('3');
  });

  it('un ejercicio borrado del catálogo conserva su nombre y también se puede editar y quitar', async () => {
    structure.read.mockResolvedValue(
      plan([day('d1', 0, 'Lunes', [exercise({ id: 'e1', exerciseId: null })])]),
    );

    await openPlan();

    expect(await screen.findByText('Press banca')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Editar Press banca' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Quitar Press banca del día' })).toBeOnTheScreen();
  });

  it('si falla al guardar avisa con «Reintentar», conserva el formulario y reintenta con lo mismo', async () => {
    structure.updateExercise.mockRejectedValueOnce(new AppError('network'));
    const form = await openEdit();
    await fireEvent.changeText(within(form).getByTestId('edit-exercise-e1-sets'), '6');

    await fireEvent.press(
      screen.getByRole('button', { name: 'Guardar los cambios de Press banca' }),
    );

    expect(await screen.findByText(NETWORK_TEXT)).toBeOnTheScreen();
    expect(screen.getByTestId('edit-exercise-e1')).toBeOnTheScreen();
    await fireEvent.press(
      within(screen.getByTestId('toast')).getByRole('button', { name: 'Reintentar' }),
    );
    await waitFor(() => {
      expect(structure.updateExercise).toHaveBeenCalledTimes(2);
    });
    expect(structure.updateExercise).toHaveBeenLastCalledWith(
      'e1',
      expect.objectContaining({ sets: 6 }),
      EXERCISE_STAMP,
    );
  });

  it('si otro cambió el ejercicio antes (conflict) avisa sin «Reintentar», cierra el formulario y enseña lo de ahora; editar de nuevo manda la marca nueva', async () => {
    structure.updateExercise.mockRejectedValueOnce(new AppError('conflict'));
    structure.read
      .mockResolvedValueOnce(plan())
      .mockResolvedValue(
        plan([
          day('d1', 0, 'Lunes', [exercise({ id: 'e1', sets: 7, updatedAt: NEWER_STAMP }), SQUAT]),
          day('d2', 1, null),
        ]),
      );
    const form = await openEdit();
    await fireEvent.changeText(within(form).getByTestId('edit-exercise-e1-sets'), '6');

    await fireEvent.press(
      screen.getByRole('button', { name: 'Guardar los cambios de Press banca' }),
    );

    expect(await screen.findByText(CONFLICT_TEXT)).toBeOnTheScreen();
    expect(
      within(screen.getByTestId('toast')).queryByRole('button', { name: 'Reintentar' }),
    ).toBeNull();
    // Se cierra el formulario y se ve lo que guardó el otro (7 series), no lo que se estaba escribiendo (6).
    expect(await screen.findByText('7 series de 8–12 reps')).toBeOnTheScreen();
    expect(screen.queryByTestId('edit-exercise-e1')).toBeNull();
    expect(structure.updateExercise).toHaveBeenCalledTimes(1);

    // Editar de nuevo parte de lo de ahora y manda la marca nueva.
    await fireEvent.press(await screen.findByRole('button', { name: 'Editar Press banca' }));
    await fireEvent.press(
      await screen.findByRole('button', { name: 'Guardar los cambios de Press banca' }),
    );
    await waitFor(() => {
      expect(structure.updateExercise).toHaveBeenLastCalledWith(
        'e1',
        expect.objectContaining({ sets: 7 }),
        NEWER_STAMP,
      );
    });
  });

  it('«Quitar» borra ese ejercicio y solo ese', async () => {
    structure.read
      .mockResolvedValueOnce(plan())
      .mockResolvedValue(plan([day('d1', 0, 'Lunes', [SQUAT])]));
    await openPlan();

    await fireEvent.press(
      await screen.findByRole('button', { name: 'Quitar Press banca del día' }),
    );

    await waitFor(() => {
      expect(structure.removeExercise).toHaveBeenCalledWith('e1');
    });
    await waitFor(() => {
      expect(screen.queryByTestId('exercise-row-e1')).toBeNull();
    });
    expect(screen.getByTestId('exercise-row-e2')).toBeOnTheScreen();
    expect(structure.removeExercise).toHaveBeenCalledTimes(1);
  });

  it('mientras se quita, «Quitar» aparece ocupado y «Editar» no se puede pulsar', async () => {
    const pending = deferred();
    structure.removeExercise.mockReturnValue(pending.promise);
    await openPlan();

    await fireEvent.press(
      await screen.findByRole('button', { name: 'Quitar Press banca del día' }),
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Quitar Press banca del día' })).toBeBusy();
    });
    expect(screen.getByRole('button', { name: 'Editar Press banca' })).toBeDisabled();
    // El otro ejercicio no se ve afectado.
    expect(screen.getByRole('button', { name: 'Editar Sentadilla' })).toBeEnabled();
    await act(async () => {
      pending.resolve();
    });
  });

  it('si falla al quitar avisa con «Reintentar» y quita ese mismo ejercicio', async () => {
    structure.removeExercise.mockRejectedValueOnce(new AppError('network'));
    await openPlan();
    await fireEvent.press(
      await screen.findByRole('button', { name: 'Quitar Press banca del día' }),
    );

    expect(await screen.findByText(NETWORK_TEXT)).toBeOnTheScreen();
    await fireEvent.press(
      within(screen.getByTestId('toast')).getByRole('button', { name: 'Reintentar' }),
    );

    await waitFor(() => {
      expect(structure.removeExercise).toHaveBeenCalledTimes(2);
    });
    expect(structure.removeExercise).toHaveBeenLastCalledWith('e1');
  });
});

describe('subir, bajar y duplicar ejercicios (T4.13)', () => {
  /** Abre el plan y las «Opciones» de un ejercicio. */
  async function openExerciseOptions(exerciseRowId: string) {
    await openPlan();
    await fireEvent.press(await screen.findByTestId(`exercise-options-${exerciseRowId}`));
  }

  /** Tres ejercicios en un día (e1, e5 «Remo», e2): e5 es el de en medio, que se puede subir y bajar. */
  const THREE = (status?: PlanStructure['plan']['status']) =>
    plan(
      [
        day('d1', 0, 'Lunes', [
          exercise({ id: 'e1' }),
          exercise({ id: 'e5', position: 1, exerciseName: 'Remo' }),
          SQUAT,
        ]),
      ],
      status,
    );

  it('cada ejercicio tiene su botón «Opciones», con su nombre, y las acciones empiezan cerradas', async () => {
    await openPlan();

    expect(
      await screen.findByRole('button', { name: 'Opciones de Press banca' }),
    ).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Opciones de Sentadilla' })).toBeOnTheScreen();
    expect(screen.queryByTestId('exercise-actions-e1')).toBeNull();
  });

  it('abrir las opciones enseña subir, bajar y duplicar, y el botón pasa a «Cerrar» (texto visible y etiqueta)', async () => {
    await openExerciseOptions('e2');

    const actions = await screen.findByTestId('exercise-actions-e2');
    for (const name of ['Subir Sentadilla', 'Bajar Sentadilla', 'Duplicar Sentadilla']) {
      expect(within(actions).getByRole('button', { name })).toBeOnTheScreen();
    }
    for (const label of ['Subir', 'Bajar', 'Duplicar']) {
      expect(within(actions).getByText(label)).toBeOnTheScreen();
    }
    const toggle = screen.getByTestId('exercise-options-e2');
    expect(within(toggle).getByText('Cerrar')).toBeOnTheScreen();
    expect(
      screen.getByRole('button', { name: 'Cerrar las opciones de Sentadilla' }),
    ).toBeOnTheScreen();

    await fireEvent.press(toggle);

    expect(screen.queryByTestId('exercise-actions-e2')).toBeNull();
    expect(
      within(screen.getByTestId('exercise-options-e2')).getByText('Opciones'),
    ).toBeOnTheScreen();
  });

  it('subir el primero y bajar el último están desactivados y no escriben nada', async () => {
    await openExerciseOptions('e1');

    expect(screen.getByRole('button', { name: 'Subir Press banca' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Bajar Press banca' })).toBeEnabled();
    await fireEvent.press(screen.getByTestId('exercise-options-e2'));
    expect(screen.getByRole('button', { name: 'Bajar Sentadilla' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Subir Sentadilla' })).toBeEnabled();
    await fireEvent.press(screen.getByRole('button', { name: 'Subir Press banca' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Bajar Sentadilla' }));

    expect(structure.reorderExercises).not.toHaveBeenCalled();
  });

  it('un ejercicio único en su día no se puede subir ni bajar, pero sí duplicar', async () => {
    structure.read.mockResolvedValue(plan([day('d1', 0, 'Lunes', [PRESS])]));
    await openExerciseOptions('e1');

    expect(screen.getByRole('button', { name: 'Subir Press banca' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Bajar Press banca' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Duplicar Press banca' })).toBeEnabled();
  });

  it('«Bajar» manda el día y la lista COMPLETA de sus ejercicios con ese movido', async () => {
    structure.read.mockResolvedValue(THREE());
    await openExerciseOptions('e1');

    await fireEvent.press(screen.getByRole('button', { name: 'Bajar Press banca' }));

    await waitFor(() => {
      expect(structure.reorderExercises).toHaveBeenCalledWith('d1', ['e5', 'e1', 'e2']);
    });
  });

  it('«Subir» manda su posición anterior y no toca los demás días', async () => {
    structure.read.mockResolvedValue(THREE());
    await openExerciseOptions('e2');

    await fireEvent.press(screen.getByRole('button', { name: 'Subir Sentadilla' }));

    await waitFor(() => {
      expect(structure.reorderExercises).toHaveBeenCalledWith('d1', ['e1', 'e2', 'e5']);
    });
    expect(structure.reorderDays).not.toHaveBeenCalled();
  });

  it('tras mover, la pantalla enseña el orden que se lee de la base de datos', async () => {
    structure.read.mockResolvedValue(THREE());
    structure.reorderExercises.mockImplementation(() => {
      structure.read.mockResolvedValue(
        plan([
          day('d1', 0, 'Lunes', [
            exercise({ id: 'e5', exerciseName: 'Remo' }),
            exercise({ id: 'e1', position: 1 }),
            { ...SQUAT, position: 2 },
          ]),
        ]),
      );
      return Promise.resolve();
    });
    await openExerciseOptions('e1');

    await fireEvent.press(screen.getByRole('button', { name: 'Bajar Press banca' }));

    await waitFor(() => {
      const ids = within(screen.getByTestId('day-d1'))
        .getAllByTestId(/^exercise-row-/)
        .map((node) => String(node.props.testID));
      expect(ids).toEqual(['exercise-row-e5', 'exercise-row-e1', 'exercise-row-e2']);
    });
  });

  it('mientras se mueve, subir, bajar y duplicar de ese ejercicio no se pueden volver a pulsar', async () => {
    const pending = deferred();
    structure.read.mockResolvedValue(THREE());
    structure.reorderExercises.mockReturnValue(pending.promise);
    // El de en medio: sin una escritura en curso se puede subir y bajar.
    await openExerciseOptions('e5');
    expect(screen.getByRole('button', { name: 'Subir Remo' })).toBeEnabled();

    await fireEvent.press(screen.getByRole('button', { name: 'Bajar Remo' }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Bajar Remo' })).toBeDisabled();
    });
    expect(screen.getByRole('button', { name: 'Subir Remo' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Duplicar Remo' })).toBeDisabled();
    await act(async () => {
      pending.resolve();
    });
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Duplicar Remo' })).toBeEnabled();
    });
    expect(screen.getByRole('button', { name: 'Subir Remo' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Bajar Remo' })).toBeEnabled();
  });

  it('si la lista ya no es la del día (conflict) avisa sin «Reintentar» y vuelve a leer el plan', async () => {
    structure.reorderExercises.mockRejectedValueOnce(new AppError('conflict'));
    await openExerciseOptions('e1');

    await fireEvent.press(screen.getByRole('button', { name: 'Bajar Press banca' }));

    expect(await screen.findByText(CONFLICT_TEXT)).toBeOnTheScreen();
    expect(
      within(screen.getByTestId('toast')).queryByRole('button', { name: 'Reintentar' }),
    ).toBeNull();
    await waitFor(() => {
      expect(structure.read).toHaveBeenCalledTimes(2);
    });
  });

  it('un fallo de red al mover avisa con «Reintentar» y repite el mismo movimiento', async () => {
    structure.reorderExercises.mockRejectedValueOnce(new AppError('network'));
    await openExerciseOptions('e1');

    await fireEvent.press(screen.getByRole('button', { name: 'Bajar Press banca' }));

    expect(await screen.findByText(NETWORK_TEXT)).toBeOnTheScreen();
    await fireEvent.press(
      within(screen.getByTestId('toast')).getByRole('button', { name: 'Reintentar' }),
    );
    await waitFor(() => {
      expect(structure.reorderExercises).toHaveBeenCalledTimes(2);
    });
    expect(structure.reorderExercises).toHaveBeenLastCalledWith('d1', ['e2', 'e1']);
  });

  it('duplicar manda el id de ese ejercicio y cierra las opciones', async () => {
    await openExerciseOptions('e1');

    await fireEvent.press(screen.getByRole('button', { name: 'Duplicar Press banca' }));

    await waitFor(() => {
      expect(structure.duplicateExercise).toHaveBeenCalledWith('e1');
    });
    await waitFor(() => {
      expect(screen.queryByTestId('exercise-actions-e1')).toBeNull();
    });
    expect(structure.duplicateDay).not.toHaveBeenCalled();
  });

  it('mientras se duplica, «Duplicar» aparece ocupado y subir y bajar no se pueden pulsar', async () => {
    const pending = deferred();
    structure.read.mockResolvedValue(THREE());
    structure.duplicateExercise.mockReturnValue(pending.promise);
    await openExerciseOptions('e5');

    await fireEvent.press(screen.getByRole('button', { name: 'Duplicar Remo' }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Duplicar Remo' })).toBeBusy();
    });
    expect(screen.getByRole('button', { name: 'Subir Remo' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Bajar Remo' })).toBeDisabled();
    await act(async () => {
      pending.resolve();
    });
  });

  it('si falla duplicar avisa y deja las opciones abiertas; «Reintentar» duplica el mismo ejercicio', async () => {
    structure.duplicateExercise.mockRejectedValueOnce(new AppError('network'));
    await openExerciseOptions('e1');

    await fireEvent.press(screen.getByRole('button', { name: 'Duplicar Press banca' }));

    expect(await screen.findByText(NETWORK_TEXT)).toBeOnTheScreen();
    expect(screen.getByTestId('exercise-actions-e1')).toBeOnTheScreen();
    await fireEvent.press(
      within(screen.getByTestId('toast')).getByRole('button', { name: 'Reintentar' }),
    );
    await waitFor(() => {
      expect(structure.duplicateExercise).toHaveBeenCalledTimes(2);
    });
    expect(structure.duplicateExercise).toHaveBeenLastCalledWith('e1');
  });

  it('las opciones de cada ejercicio se abren por separado y «Editar» las esconde mientras dura el formulario', async () => {
    await openExerciseOptions('e1');
    await fireEvent.press(screen.getByTestId('exercise-options-e2'));
    expect(screen.getByTestId('exercise-actions-e1')).toBeOnTheScreen();
    expect(screen.getByTestId('exercise-actions-e2')).toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId('change-exercise-e1'));

    expect(screen.queryByTestId('exercise-actions-e1')).toBeNull();
    expect(screen.getByTestId('exercise-actions-e2')).toBeOnTheScreen();
  });

  it('si el plan se archiva con las opciones abiertas, ni el botón ni las acciones siguen cuando se vuelve a leer', async () => {
    structure.read.mockResolvedValue(THREE());
    structure.reorderExercises.mockImplementation(() => {
      structure.read.mockResolvedValue(THREE('archived'));
      return Promise.resolve();
    });
    await openExerciseOptions('e1');
    expect(screen.getByTestId('exercise-actions-e1')).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole('button', { name: 'Bajar Press banca' }));

    await waitFor(() => {
      expect(screen.queryByTestId('exercise-options-e1')).toBeNull();
    });
    expect(screen.queryByTestId('exercise-actions-e1')).toBeNull();
    expect(screen.getByTestId('exercise-row-e1')).toBeOnTheScreen();
  });

  it('un plan archivado no ofrece opciones de ejercicio: solo se consulta', async () => {
    structure.read.mockResolvedValue(plan([day('d1', 0, 'Lunes', [PRESS, SQUAT])], 'archived'));

    await openPlan();

    expect(await screen.findByTestId('exercise-row-e1')).toBeOnTheScreen();
    expect(screen.queryByTestId('exercise-options-e1')).toBeNull();
  });
});
