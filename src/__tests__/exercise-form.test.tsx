import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { testRouter } from 'expo-router/testing-library';

import '@/core/i18n';
import { AppError } from '@/core/errors';
import library from '@/core/i18n/locales/es/library.json';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useRecoveryStore } from '@/features/auth/hooks/recovery-store';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';
import { useToastStore } from '@/features/feedback/hooks/toast-store';
import { exercisesRepository } from '@/features/library/data/exercises-repository';
import { foodsRepository } from '@/features/library/data/foods-repository';
import type { Exercise } from '@/features/library/domain/exercise';
import { EXERCISE_FORM_ERROR_CODES } from '@/features/library/domain/exercise-form';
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
jest.mock('@/features/clients/data/clients-repository', () => ({
  CLIENT_LIST_LIMIT: 500,
  clientsRepository: { list: jest.fn().mockResolvedValue([]) },
}));

const exercises = jest.mocked(exercisesRepository);
const foods = jest.mocked(foodsRepository);
const onboarding = jest.mocked(onboardingRepository);

const NETWORK_TEXT = 'No hay conexión. Comprueba tu red e inténtalo de nuevo.';
const URL_TEXT =
  'El enlace tiene que empezar por https:// y ser una dirección válida, sin espacios.';

function exercise(id: string, name: string, overrides: Partial<Exercise> = {}): Exercise {
  return {
    id,
    name,
    muscleGroup: 'Espalda',
    equipment: 'Barra',
    instructions: 'Espalda recta.',
    videoUrl: 'https://example.com/remo',
    source: 'custom',
    isOwn: true,
    ...overrides,
  };
}

const OWN = exercise('own-1', 'Mi remo');
const CATALOG = exercise('cat-1', 'Press banca', {
  source: 'seed',
  isOwn: false,
  instructions: null,
  videoUrl: null,
});

/** Abre la sección Ejercicios de la Biblioteca como lo haría un profesional con el alta completa. */
async function openExercises() {
  useSessionStore.getState().applySession(fakeAuthSession('pro-1'));
  onboarding.readState.mockResolvedValue({ completed: true, role: 'professional' });
  await renderApp('/professional');
  await waitFor(() => {
    expect(screen).toHavePathname('/professional');
  });
  // Un enlace en frío a una ruta de la zona pierde el destino (ADR 0017): se entra primero y se navega después.
  await testRouter.navigate('/professional/library');
  await screen.findByLabelText('Buscar alimento');
  await fireEvent.press(screen.getByTestId('library-section-exercises'));
  await screen.findByLabelText('Buscar ejercicio');
}

const field = (label: string) => screen.getByLabelText(label);

async function fill(values: Record<string, string>) {
  for (const [label, value] of Object.entries(values)) {
    await fireEvent.changeText(field(label), value);
  }
}

const VALID_FIELDS = { Nombre: 'Mi remo' };

const save = () => screen.getByRole('button', { name: 'Guardar ejercicio' });

async function openNewForm() {
  await openExercises();
  await fireEvent.press(screen.getByRole('button', { name: 'Nuevo ejercicio' }));
  await screen.findByRole('button', { name: 'Guardar ejercicio' });
}

beforeEach(() => {
  mockNativeSettings();
  exercises.search.mockReset().mockResolvedValue([]);
  exercises.get.mockReset().mockResolvedValue(OWN);
  exercises.create.mockReset().mockResolvedValue(OWN);
  exercises.update.mockReset().mockResolvedValue(OWN);
  foods.search.mockReset().mockResolvedValue([]);
  onboarding.readState.mockReset();
  useSessionStore.setState(LOADING_SESSION);
  useRecoveryStore.setState({ pending: false });
  useToastStore.setState({ toast: null });
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('alta de un ejercicio propio (T4.5)', () => {
  it('«Nuevo ejercicio» abre el formulario vacío, con la pista del enlace', async () => {
    await openNewForm();

    expect(
      screen.getByText('Un enlace que empiece por https://, por ejemplo de YouTube.'),
    ).toBeOnTheScreen();
    for (const label of [
      'Nombre',
      'Grupo muscular (opcional)',
      'Material (opcional)',
      'Instrucciones (opcional)',
      'Enlace a un vídeo (opcional)',
    ]) {
      expect(field(label)).toHaveDisplayValue('');
    }
  });

  it('guarda con una URL https válida y el dueño de la sesión, y vuelve a la lista con el ejercicio nuevo', async () => {
    await openNewForm();
    exercises.search.mockResolvedValue([OWN]);

    await fill({
      ...VALID_FIELDS,
      'Grupo muscular (opcional)': ' Espalda ',
      'Material (opcional)': 'Barra',
      'Instrucciones (opcional)': 'Espalda recta.',
      'Enlace a un vídeo (opcional)': ' https://example.com/remo ',
    });
    await fireEvent.press(save());

    await waitFor(() => {
      expect(exercises.create).toHaveBeenCalledTimes(1);
    });
    expect(exercises.create).toHaveBeenCalledWith('pro-1', {
      name: 'Mi remo',
      muscleGroup: 'Espalda',
      equipment: 'Barra',
      instructions: 'Espalda recta.',
      videoUrl: 'https://example.com/remo',
    });
    // Vuelve a la lista, que se ha vuelto a leer y enseña el ejercicio nuevo.
    expect(await screen.findByText('Mi remo')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Guardar ejercicio' })).toBeNull();
  });

  it('solo el nombre es obligatorio: lo demás vacío se guarda como null (sin dato)', async () => {
    await openNewForm();

    await fill(VALID_FIELDS);
    await fireEvent.press(save());

    await waitFor(() => {
      expect(exercises.create).toHaveBeenCalledWith('pro-1', {
        name: 'Mi remo',
        muscleGroup: null,
        equipment: null,
        instructions: null,
        videoUrl: null,
      });
    });
  });

  it('un formulario vacío avisa del nombre y no guarda nada', async () => {
    await openNewForm();

    await fireEvent.press(save());

    expect(await screen.findByText('Escribe el nombre del ejercicio.')).toBeOnTheScreen();
    expect(exercises.create).not.toHaveBeenCalled();
  });

  it.each([
    ['http://example.com/v', 'sin https'],
    ['example.com/v', 'sin esquema'],
    ['https://youtube.com@otro.example/v', 'con usuario antes del dominio'],
    ['https://exa mple.com/v', 'con espacios'],
    ['javascript:alert(1)', 'de otro tipo'],
  ])('rechaza la URL «%s» (%s) y no guarda nada', async (url) => {
    await openNewForm();

    await fill({ ...VALID_FIELDS, 'Enlace a un vídeo (opcional)': url });
    await fireEvent.press(save());

    expect(await screen.findByText(URL_TEXT)).toBeOnTheScreen();
    expect(exercises.create).not.toHaveBeenCalled();
  });

  it('al corregir la URL deja guardar', async () => {
    await openNewForm();
    await fill({ ...VALID_FIELDS, 'Enlace a un vídeo (opcional)': 'http://example.com/v' });
    await fireEvent.press(save());
    await screen.findByText(URL_TEXT);

    await fill({ 'Enlace a un vídeo (opcional)': 'https://example.com/v' });
    await fireEvent.press(save());

    await waitFor(() => {
      expect(exercises.create).toHaveBeenCalledWith(
        'pro-1',
        expect.objectContaining({ videoUrl: 'https://example.com/v' }),
      );
    });
  });

  it('avisa si un texto se pasa de largo', async () => {
    await openNewForm();

    await fill({
      Nombre: 'n'.repeat(201),
      'Grupo muscular (opcional)': 'g'.repeat(61),
    });
    await fireEvent.press(save());

    expect(await screen.findByText(/El nombre es demasiado largo/)).toBeOnTheScreen();
    expect(screen.getByText(/El grupo muscular es demasiado largo/)).toBeOnTheScreen();
    expect(exercises.create).not.toHaveBeenCalled();
  });

  it('si el servidor falla avisa con «Reintentar», conserva lo escrito y reintenta con lo mismo', async () => {
    exercises.create.mockRejectedValueOnce(new AppError('network'));
    await openNewForm();
    await fill(VALID_FIELDS);

    await fireEvent.press(save());

    expect(await screen.findByText(NETWORK_TEXT)).toBeOnTheScreen();
    expect(field('Nombre')).toHaveDisplayValue('Mi remo');
    await fireEvent.press(
      within(screen.getByTestId('toast')).getByRole('button', { name: 'Reintentar' }),
    );

    await waitFor(() => {
      expect(exercises.create).toHaveBeenCalledTimes(2);
    });
    expect(exercises.create).toHaveBeenLastCalledWith(
      'pro-1',
      expect.objectContaining({ name: 'Mi remo' }),
    );
  });
});

describe('edición de un ejercicio propio (T4.5)', () => {
  it('abre el formulario con los valores del ejercicio y guarda los cambios por su id', async () => {
    exercises.search.mockResolvedValue([OWN]);
    await openExercises();
    await fireEvent.press(await screen.findByRole('button', { name: /Mi remo/ }));

    await screen.findByRole('button', { name: 'Guardar cambios' });
    expect(exercises.get).toHaveBeenCalledWith('own-1');
    expect(field('Nombre')).toHaveDisplayValue('Mi remo');
    expect(field('Grupo muscular (opcional)')).toHaveDisplayValue('Espalda');
    expect(field('Material (opcional)')).toHaveDisplayValue('Barra');
    expect(field('Instrucciones (opcional)')).toHaveDisplayValue('Espalda recta.');
    expect(field('Enlace a un vídeo (opcional)')).toHaveDisplayValue('https://example.com/remo');

    await fill({ Nombre: 'Remo con barra', 'Material (opcional)': '' });
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar cambios' }));

    await waitFor(() => {
      expect(exercises.update).toHaveBeenCalledTimes(1);
    });
    expect(exercises.update).toHaveBeenCalledWith('own-1', {
      name: 'Remo con barra',
      muscleGroup: 'Espalda',
      equipment: null,
      instructions: 'Espalda recta.',
      videoUrl: 'https://example.com/remo',
    });
    expect(exercises.create).not.toHaveBeenCalled();
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Guardar cambios' })).toBeNull();
    });
  });

  it('un ejercicio que no existe o no se ve lo dice', async () => {
    exercises.get.mockResolvedValue(null);
    await openExercises();

    await testRouter.navigate('/professional/exercise/nada');

    expect(
      await screen.findByText('No se encuentra este ejercicio. Puede que se haya borrado.'),
    ).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Guardar cambios' })).toBeNull();
  });

  it('uno del catálogo no se edita, aunque se abra su ruta a mano', async () => {
    exercises.get.mockResolvedValue(CATALOG);
    await openExercises();

    await testRouter.navigate('/professional/exercise/cat-1');

    expect(
      await screen.findByText(
        'Los ejercicios del catálogo no se pueden editar. Crea uno propio con tus datos.',
      ),
    ).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Guardar cambios' })).toBeNull();
  });

  it('si no se puede leer, dice por qué y «Reintentar» lo vuelve a pedir', async () => {
    exercises.get.mockRejectedValueOnce(new AppError('forbidden'));
    await openExercises();

    await testRouter.navigate('/professional/exercise/own-1');

    expect(await screen.findByText('No tienes permiso para hacer esto.')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByRole('button', { name: 'Guardar cambios' })).toBeOnTheScreen();
    expect(exercises.get).toHaveBeenCalledTimes(2);
  });

  it('mientras carga lo dice', async () => {
    exercises.get.mockReturnValue(new Promise(() => undefined));
    await openExercises();

    await testRouter.navigate('/professional/exercise/own-1');

    expect(await screen.findByText('Cargando el ejercicio…')).toBeOnTheScreen();
  });
});

describe('textos de validación del formulario de ejercicios', () => {
  it('cada código tiene su texto, y no sobra ninguno (el comprobador de claves no ve las compuestas)', () => {
    expect(Object.keys(library.exerciseForm.validation).sort()).toEqual(
      [...EXERCISE_FORM_ERROR_CODES].sort(),
    );
  });
});
