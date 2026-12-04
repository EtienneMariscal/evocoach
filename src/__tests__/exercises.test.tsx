import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { testRouter } from 'expo-router/testing-library';

import '@/core/i18n';
import { AppError } from '@/core/errors';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useRecoveryStore } from '@/features/auth/hooks/recovery-store';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';
import { useToastStore } from '@/features/feedback/hooks/toast-store';
import { exercisesRepository } from '@/features/library/data/exercises-repository';
import { foodsRepository } from '@/features/library/data/foods-repository';
import { EXERCISE_SEARCH_LIMIT, type Exercise } from '@/features/library/domain/exercise';
import type { Food } from '@/features/library/domain/food';
import { onboardingRepository } from '@/features/onboarding/data/onboarding-repository';
import { renderApp } from '@/testing/render-app';
import { mockNativeSettings } from '@/ui/test-utils';

jest.mock('@/features/library/data/exercises-repository', () => ({
  exercisesRepository: { search: jest.fn(), get: jest.fn(), create: jest.fn(), update: jest.fn() },
}));
jest.mock('@/features/library/data/foods-repository', () => ({
  foodsRepository: { search: jest.fn() },
}));
jest.mock('@/features/onboarding/data/onboarding-repository', () => ({
  onboardingRepository: {
    readState: jest.fn(),
    previewInvitation: jest.fn(),
    completeOnboarding: jest.fn(),
    recordConsent: jest.fn(),
  },
}));
// La pantalla de clientes no se abre aquí, pero la guarda de la zona del profesional la monta junto a las demás pestañas.
jest.mock('@/features/clients/data/clients-repository', () => ({
  CLIENT_LIST_LIMIT: 500,
  clientsRepository: { list: jest.fn().mockResolvedValue([]) },
}));

const exercises = jest.mocked(exercisesRepository);
const foods = jest.mocked(foodsRepository);
const onboarding = jest.mocked(onboardingRepository);

const SEARCH_LABEL = 'Buscar ejercicio';

function exercise(id: string, name: string, overrides: Partial<Exercise> = {}): Exercise {
  return {
    id,
    name,
    muscleGroup: 'Pecho',
    equipment: 'Barra',
    instructions: null,
    videoUrl: null,
    source: 'seed',
    isOwn: false,
    ...overrides,
  };
}

const FOOD: Food = {
  id: 'food-1',
  name: 'Manzana',
  brand: null,
  kcal: 52,
  proteinG: 0.3,
  carbsG: 13.8,
  fatG: 0.2,
  fiberG: 2.4,
  source: 'bedca',
  isOwn: false,
};

/** Abre la pestaña Biblioteca (que empieza en Alimentos) como lo haría un profesional con el alta completa. */
async function openLibrary() {
  useSessionStore.getState().applySession(fakeAuthSession('pro-1'));
  onboarding.readState.mockResolvedValue({ completed: true, role: 'professional' });
  await renderApp('/professional');
  await waitFor(() => {
    expect(screen).toHavePathname('/professional');
  });
  // Un enlace en frío a una ruta de la zona pierde el destino (ADR 0017): se entra primero y se navega después.
  await testRouter.navigate('/professional/library');
  await screen.findByLabelText('Buscar alimento');
}

/** Abre la Biblioteca y pasa a la sección Ejercicios. */
async function openExercises() {
  await openLibrary();
  await fireEvent.press(screen.getByTestId('library-section-exercises'));
  await screen.findByLabelText(SEARCH_LABEL);
}

beforeEach(() => {
  mockNativeSettings();
  exercises.search.mockReset().mockResolvedValue([]);
  exercises.get.mockReset().mockResolvedValue(null);
  foods.search.mockReset().mockResolvedValue([FOOD]);
  onboarding.readState.mockReset();
  useSessionStore.setState(LOADING_SESSION);
  useRecoveryStore.setState({ pending: false });
  useToastStore.setState({ toast: null });
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('selector de la Biblioteca (T4.5)', () => {
  it('empieza en Alimentos y marca esa sección como seleccionada (con texto, no solo con color)', async () => {
    await openLibrary();

    expect(await screen.findByText('Manzana')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Alimentos, seleccionado' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Ejercicios' })).toBeOnTheScreen();
    expect(exercises.search).not.toHaveBeenCalled();
  });

  it('«Ejercicios» cambia de sección, y «Alimentos» devuelve la lista de alimentos', async () => {
    await openExercises();

    expect(screen.getByRole('button', { name: 'Ejercicios, seleccionado' })).toBeOnTheScreen();
    expect(screen.queryByLabelText('Buscar alimento')).toBeNull();
    expect(exercises.search).toHaveBeenCalledWith('');

    await fireEvent.press(screen.getByRole('button', { name: 'Alimentos' }));

    expect(await screen.findByText('Manzana')).toBeOnTheScreen();
    expect(screen.queryByLabelText(SEARCH_LABEL)).toBeNull();
  });
});

describe('pantalla Ejercicios (T4.5)', () => {
  it('sin ejercicios lo dice, y la primera búsqueda es la del texto vacío', async () => {
    await openExercises();

    expect(
      await screen.findByText('Todavía no hay ejercicios en tu biblioteca.'),
    ).toBeOnTheScreen();
    expect(screen.getByText('0 ejercicios')).toBeOnTheScreen();
    expect(exercises.search).toHaveBeenCalledTimes(1);
    expect(exercises.search).toHaveBeenCalledWith('');
  });

  it('mientras carga lo dice', async () => {
    exercises.search.mockReturnValue(new Promise(() => undefined));

    await openExercises();

    expect(await screen.findByText('Cargando ejercicios…')).toBeOnTheScreen();
    expect(screen.queryByText(/^\d+ ejercicios?$/)).toBeNull();
  });

  it('enseña cada ejercicio con su grupo y su material, y cuántos hay', async () => {
    exercises.search.mockResolvedValue([
      exercise('1', 'Press banca'),
      exercise('2', 'Dominadas', { muscleGroup: 'Espalda', equipment: null }),
      exercise('3', 'Burpees', { muscleGroup: null, equipment: 'Sin material' }),
      exercise('4', 'Plancha', { muscleGroup: null, equipment: null }),
    ]);

    await openExercises();

    expect(await screen.findByText('4 ejercicios')).toBeOnTheScreen();
    expect(within(screen.getByTestId('exercise-1')).getByText('Pecho · Barra')).toBeOnTheScreen();
    expect(within(screen.getByTestId('exercise-2')).getByText('Espalda')).toBeOnTheScreen();
    expect(within(screen.getByTestId('exercise-3')).getByText('Sin material')).toBeOnTheScreen();
    expect(within(screen.getByTestId('exercise-4')).getByText('Plancha')).toBeOnTheScreen();
  });

  it('con un solo ejercicio el contador va en singular', async () => {
    exercises.search.mockResolvedValue([exercise('1', 'Press banca')]);

    await openExercises();

    expect(await screen.findByText('1 ejercicio')).toBeOnTheScreen();
  });

  it('«Propio» solo en los ejercicios del profesional', async () => {
    exercises.search.mockResolvedValue([
      exercise('1', 'Press banca'),
      exercise('2', 'Mi remo', { source: 'custom', isOwn: true }),
    ]);

    await openExercises();

    expect(await screen.findByText('Mi remo')).toBeOnTheScreen();
    expect(within(screen.getByTestId('exercise-1')).queryByText('Propio')).toBeNull();
    expect(within(screen.getByTestId('exercise-2')).getByText('Propio')).toBeOnTheScreen();
  });

  it('solo los ejercicios propios se pueden pulsar para editarlos; los del catálogo no', async () => {
    exercises.search.mockResolvedValue([
      exercise('1', 'Press banca'),
      exercise('2', 'Mi remo', { source: 'custom', isOwn: true }),
    ]);

    await openExercises();

    expect(
      await screen.findByRole('button', { name: /Mi remo.*Ejercicio propio/ }),
    ).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: /Press banca/ })).toBeNull();
  });

  it('tocar un ejercicio propio abre su edición, y «Nuevo ejercicio» el alta', async () => {
    exercises.search.mockResolvedValue([exercise('own-1', 'Mi remo', { isOwn: true })]);
    await openExercises();

    await fireEvent.press(await screen.findByRole('button', { name: /Mi remo/ }));
    await waitFor(() => {
      expect(screen).toHavePathname('/professional/exercise/own-1');
    });

    await testRouter.back();
    await fireEvent.press(await screen.findByRole('button', { name: 'Nuevo ejercicio' }));

    await waitFor(() => {
      expect(screen).toHavePathname('/professional/exercise/new');
    });
  });

  describe('búsqueda', () => {
    it('espera a que se deje de escribir: una sola consulta con el texto final, tal como se escribió', async () => {
      await openExercises();
      await screen.findByText('0 ejercicios');
      exercises.search.mockClear();

      for (const text of ['B', 'BÍ', 'BÍC', 'BÍCEPS']) {
        await fireEvent.changeText(screen.getByLabelText(SEARCH_LABEL), text);
      }

      await waitFor(() => {
        expect(exercises.search).toHaveBeenCalledWith('BÍCEPS');
      });
      // Las tildes y las mayúsculas las resuelve la base de datos: el cliente no quita nada.
      expect(exercises.search).toHaveBeenCalledTimes(1);
    });

    it('espacios de más no cambian la búsqueda: «remo  » y «remo» comparten consulta', async () => {
      exercises.search.mockResolvedValue([exercise('1', 'Remo con barra')]);
      await openExercises();
      await screen.findByText('Remo con barra');
      exercises.search.mockClear();

      await fireEvent.changeText(screen.getByLabelText(SEARCH_LABEL), '  remo   ');
      await waitFor(() => {
        expect(exercises.search).toHaveBeenCalledWith('remo');
      });
      await fireEvent.changeText(screen.getByLabelText(SEARCH_LABEL), 'remo');
      // `renderApp` usa timers falsos: se deja pasar de sobra el retraso de la búsqueda (250 ms).
      await act(async () => {
        await jest.advanceTimersByTimeAsync(500);
      });

      expect(exercises.search).toHaveBeenCalledTimes(1);
    });

    it('enseña lo que devuelve la búsqueda y actualiza el contador', async () => {
      exercises.search.mockImplementation((query: string) =>
        Promise.resolve(
          query === 'banca'
            ? [exercise('1', 'Press banca')]
            : [exercise('1', 'Press banca'), exercise('2', 'Remo')],
        ),
      );
      await openExercises();
      await screen.findByText('2 ejercicios');

      await fireEvent.changeText(screen.getByLabelText(SEARCH_LABEL), 'banca');

      expect(await screen.findByText('1 ejercicio')).toBeOnTheScreen();
      expect(screen.queryByText('Remo')).toBeNull();
    });

    it('mientras llega la respuesta de un texto nuevo dice «Buscando…» y no vacía la lista', async () => {
      exercises.search.mockResolvedValueOnce([exercise('1', 'Press banca')]);
      exercises.search.mockReturnValue(new Promise(() => undefined));
      await openExercises();
      await screen.findByText('Press banca');

      await fireEvent.changeText(screen.getByLabelText(SEARCH_LABEL), 'remo');
      await act(async () => {
        await jest.advanceTimersByTimeAsync(300);
      });

      expect(exercises.search).toHaveBeenLastCalledWith('remo');
      expect(await screen.findByText('Buscando…')).toBeOnTheScreen();
      expect(screen.getByText('Press banca')).toBeOnTheScreen();
      expect(screen.queryByText(/^\d+ ejercicios?$/)).toBeNull();
    });

    it('sin coincidencias lo dice, y borrar el texto devuelve la lista', async () => {
      exercises.search.mockImplementation((query: string) =>
        Promise.resolve(query === '' ? [exercise('1', 'Press banca')] : []),
      );
      await openExercises();
      await screen.findByText('Press banca');

      await fireEvent.changeText(screen.getByLabelText(SEARCH_LABEL), 'zzz');

      expect(
        await screen.findByText('Ningún ejercicio coincide con la búsqueda.'),
      ).toBeOnTheScreen();
      expect(screen.getByText('0 ejercicios')).toBeOnTheScreen();

      await fireEvent.changeText(screen.getByLabelText(SEARCH_LABEL), '');

      expect(await screen.findByText('Press banca')).toBeOnTheScreen();
      expect(screen.queryByText('Ningún ejercicio coincide con la búsqueda.')).toBeNull();
    });
  });

  describe('si hay más de los que caben', () => {
    const MORE = 'Hay más ejercicios: escribe más letras para afinar la búsqueda.';

    it('con el tope lleno avisa de que hay que afinar el texto', async () => {
      exercises.search.mockResolvedValue(
        Array.from({ length: EXERCISE_SEARCH_LIMIT }, (_, index) =>
          exercise(String(index), `Ejercicio ${index}`),
        ),
      );

      await openExercises();

      expect(await screen.findByText(`${EXERCISE_SEARCH_LIMIT} ejercicios`)).toBeOnTheScreen();
      expect(screen.getByText(MORE)).toBeOnTheScreen();
    });

    it('con uno menos que el tope no avisa', async () => {
      exercises.search.mockResolvedValue(
        Array.from({ length: EXERCISE_SEARCH_LIMIT - 1 }, (_, index) =>
          exercise(String(index), `Ejercicio ${index}`),
        ),
      );

      await openExercises();

      expect(await screen.findByText(`${EXERCISE_SEARCH_LIMIT - 1} ejercicios`)).toBeOnTheScreen();
      expect(screen.queryByText(MORE)).toBeNull();
    });
  });

  it('el catálogo de ejercicios no lleva la atribución de Open Food Facts', async () => {
    exercises.search.mockResolvedValue([exercise('1', 'Press banca')]);

    await openExercises();

    expect(await screen.findByText('Press banca')).toBeOnTheScreen();
    expect(screen.queryByText(/Open Food Facts/)).toBeNull();
  });

  describe('fallos', () => {
    it('si no se puede leer, dice por qué y «Reintentar» lo vuelve a pedir', async () => {
      exercises.search.mockRejectedValueOnce(new AppError('forbidden'));
      exercises.search.mockResolvedValue([exercise('1', 'Press banca')]);

      await openExercises();

      expect(await screen.findByText('No tienes permiso para hacer esto.')).toBeOnTheScreen();
      await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));

      expect(await screen.findByText('Press banca')).toBeOnTheScreen();
      expect(exercises.search).toHaveBeenCalledTimes(2);
    });

    it('un refresco que falla con la lista cargada la deja y avisa con el texto del código', async () => {
      exercises.search.mockResolvedValueOnce([exercise('1', 'Press banca')]);
      exercises.search.mockRejectedValue(new AppError('forbidden'));
      await openExercises();
      await screen.findByText('Press banca');

      // «Tirar para refrescar»: el RefreshControl de la lista (RNTL lo expone en `refreshControl`).
      const { refreshControl } = screen.getByTestId('exercises-list').props;
      await act(async () => {
        refreshControl.props.onRefresh();
      });

      expect(await screen.findByText('No tienes permiso para hacer esto.')).toBeOnTheScreen();
      expect(
        within(screen.getByTestId('toast')).queryByRole('button', { name: 'Reintentar' }),
      ).toBeNull();
      expect(screen.getByText('Press banca')).toBeOnTheScreen();
    });
  });
});
