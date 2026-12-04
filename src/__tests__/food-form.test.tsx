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
import { foodsRepository } from '@/features/library/data/foods-repository';
import type { Food } from '@/features/library/domain/food';
import { FOOD_FORM_ERROR_CODES } from '@/features/library/domain/food-form';
import { onboardingRepository } from '@/features/onboarding/data/onboarding-repository';
import { renderApp } from '@/testing/render-app';
import { mockNativeSettings } from '@/ui/test-utils';

jest.mock('@/features/library/data/foods-repository', () => ({
  foodsRepository: { search: jest.fn(), get: jest.fn(), create: jest.fn(), update: jest.fn() },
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

const foods = jest.mocked(foodsRepository);
const onboarding = jest.mocked(onboardingRepository);

const NETWORK_TEXT = 'No hay conexión. Comprueba tu red e inténtalo de nuevo.';

function food(id: string, name: string, overrides: Partial<Food> = {}): Food {
  return {
    id,
    name,
    brand: null,
    kcal: 72.5,
    proteinG: 4.3,
    carbsG: 5,
    fatG: 3.25,
    fiberG: null,
    source: 'custom',
    isOwn: true,
    ...overrides,
  };
}

const OWN = food('own-1', 'Mi tortilla', { brand: 'Casa' });
const CATALOG = food('cat-1', 'Manzana', { source: 'bedca', isOwn: false });

/** Abre la pestaña Biblioteca como lo haría un profesional con el alta completa. */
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

const field = (label: string) => screen.getByLabelText(label);

async function fill(values: Record<string, string>) {
  for (const [label, value] of Object.entries(values)) {
    await fireEvent.changeText(field(label), value);
  }
}

/** Los campos obligatorios, con el valor de partida de un alimento válido. */
const VALID_FIELDS = {
  Nombre: 'Mi tortilla',
  'Energía (kcal)': '72,5',
  'Proteínas (g)': '4,3',
  'Carbohidratos (g)': '5',
  'Grasas (g)': '3,25',
};

const save = () => screen.getByRole('button', { name: 'Guardar alimento' });

async function openNewForm() {
  await openLibrary();
  await fireEvent.press(screen.getByRole('button', { name: 'Nuevo alimento' }));
  await screen.findByRole('button', { name: 'Guardar alimento' });
}

beforeEach(() => {
  mockNativeSettings();
  foods.search.mockReset().mockResolvedValue([]);
  foods.get.mockReset().mockResolvedValue(OWN);
  foods.create.mockReset().mockResolvedValue(OWN);
  foods.update.mockReset().mockResolvedValue(OWN);
  onboarding.readState.mockReset();
  useSessionStore.setState(LOADING_SESSION);
  useRecoveryStore.setState({ pending: false });
  useToastStore.setState({ toast: null });
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('alta de un alimento propio (T4.3)', () => {
  it('«Nuevo alimento» abre el formulario vacío, con el aviso de que los valores son por 100 g', async () => {
    await openNewForm();

    expect(
      screen.getByText(
        'Los valores son por 100 g del alimento. Puedes escribir coma o punto: 72,5.',
      ),
    ).toBeOnTheScreen();
    for (const label of ['Nombre', 'Marca (opcional)', 'Energía (kcal)', 'Fibra (g, opcional)']) {
      expect(field(label)).toHaveDisplayValue('');
    }
  });

  it('guarda con coma decimal («72,5»), con el dueño de la sesión, y vuelve a la lista con el alimento nuevo', async () => {
    await openNewForm();
    foods.search.mockResolvedValue([OWN]);

    await fill({ ...VALID_FIELDS, 'Marca (opcional)': ' Casa ', 'Fibra (g, opcional)': '2,4' });
    await fireEvent.press(save());

    await waitFor(() => {
      expect(foods.create).toHaveBeenCalledTimes(1);
    });
    expect(foods.create).toHaveBeenCalledWith('pro-1', {
      name: 'Mi tortilla',
      brand: 'Casa',
      kcal: 72.5,
      proteinG: 4.3,
      carbsG: 5,
      fatG: 3.25,
      fiberG: 2.4,
    });
    // Vuelve a la lista, que se ha vuelto a leer y enseña el alimento nuevo.
    expect(await screen.findByText('Mi tortilla · Casa')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Guardar alimento' })).toBeNull();
  });

  it('la marca y la fibra vacías se guardan como null (sin dato, no cero)', async () => {
    await openNewForm();

    await fill(VALID_FIELDS);
    await fireEvent.press(save());

    await waitFor(() => {
      expect(foods.create).toHaveBeenCalledWith(
        'pro-1',
        expect.objectContaining({ brand: null, fiberG: null }),
      );
    });
  });

  it('un formulario vacío avisa de cada campo obligatorio y no guarda nada', async () => {
    await openNewForm();

    await fireEvent.press(save());

    expect(await screen.findByText('Escribe el nombre del alimento.')).toBeOnTheScreen();
    expect(screen.getAllByText('Escribe un valor (0 si no tiene).')).toHaveLength(4);
    expect(foods.create).not.toHaveBeenCalled();
  });

  it('avisa de lo que no es un número y de lo que se sale de rango', async () => {
    await openNewForm();

    await fill({
      ...VALID_FIELDS,
      'Energía (kcal)': '1500',
      'Proteínas (g)': 'mucha',
      'Carbohidratos (g)': '101',
      'Fibra (g, opcional)': '150',
    });
    await fireEvent.press(save());

    expect(await screen.findByText('Las kcal van de 0 a 1000.')).toBeOnTheScreen();
    expect(screen.getByText('Escribe un número, por ejemplo 72,5.')).toBeOnTheScreen();
    expect(screen.getByText('Debe estar entre 0 y 100 g.')).toBeOnTheScreen();
    expect(screen.getByText('La fibra va de 0 a 100 g.')).toBeOnTheScreen();
    expect(foods.create).not.toHaveBeenCalled();
  });

  it('avisa si los macros suman más de lo posible en 100 g, y al corregirlo deja guardar', async () => {
    await openNewForm();

    await fill({
      ...VALID_FIELDS,
      'Proteínas (g)': '60',
      'Carbohidratos (g)': '50',
      'Grasas (g)': '20',
    });
    await fireEvent.press(save());

    expect(
      await screen.findByText(
        'Proteínas, carbohidratos y grasas suman más de 101 g en 100 g de alimento: revisa los valores.',
      ),
    ).toBeOnTheScreen();
    expect(foods.create).not.toHaveBeenCalled();

    await fill({ 'Proteínas (g)': '10', 'Carbohidratos (g)': '10', 'Grasas (g)': '10' });
    await fireEvent.press(save());

    await waitFor(() => {
      expect(foods.create).toHaveBeenCalledTimes(1);
    });
  });

  it('si el servidor falla avisa con «Reintentar», conserva lo escrito y reintenta con lo mismo', async () => {
    foods.create.mockRejectedValueOnce(new AppError('network'));
    await openNewForm();
    await fill(VALID_FIELDS);

    await fireEvent.press(save());

    expect(await screen.findByText(NETWORK_TEXT)).toBeOnTheScreen();
    expect(field('Nombre')).toHaveDisplayValue('Mi tortilla');
    await fireEvent.press(
      within(screen.getByTestId('toast')).getByRole('button', { name: 'Reintentar' }),
    );

    await waitFor(() => {
      expect(foods.create).toHaveBeenCalledTimes(2);
    });
    expect(foods.create).toHaveBeenLastCalledWith('pro-1', expect.objectContaining({ kcal: 72.5 }));
  });
});

describe('edición de un alimento propio (T4.3)', () => {
  it('solo los alimentos propios se pueden pulsar para editarlos; los del catálogo no', async () => {
    foods.search.mockResolvedValue([OWN, CATALOG]);

    await openLibrary();

    expect(await screen.findByText('Manzana')).toBeOnTheScreen();
    expect(
      screen.getByRole('button', { name: /Mi tortilla · Casa.*Alimento propio/ }),
    ).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: /Manzana/ })).toBeNull();
  });

  it('abre el formulario con los valores del alimento (coma decimal) y guarda los cambios por su id', async () => {
    foods.search.mockResolvedValue([OWN]);
    await openLibrary();
    await fireEvent.press(await screen.findByRole('button', { name: /Mi tortilla/ }));

    await screen.findByRole('button', { name: 'Guardar cambios' });
    expect(foods.get).toHaveBeenCalledWith('own-1');
    expect(field('Nombre')).toHaveDisplayValue('Mi tortilla');
    expect(field('Marca (opcional)')).toHaveDisplayValue('Casa');
    expect(field('Energía (kcal)')).toHaveDisplayValue('72,5');
    expect(field('Grasas (g)')).toHaveDisplayValue('3,25');
    expect(field('Fibra (g, opcional)')).toHaveDisplayValue('');

    await fill({ 'Energía (kcal)': '80,5', 'Marca (opcional)': '' });
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar cambios' }));

    await waitFor(() => {
      expect(foods.update).toHaveBeenCalledTimes(1);
    });
    expect(foods.update).toHaveBeenCalledWith('own-1', {
      name: 'Mi tortilla',
      brand: null,
      kcal: 80.5,
      proteinG: 4.3,
      carbsG: 5,
      fatG: 3.25,
      fiberG: null,
    });
    expect(foods.create).not.toHaveBeenCalled();
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Guardar cambios' })).toBeNull();
    });
  });

  it('un alimento que no existe o no se ve lo dice', async () => {
    foods.get.mockResolvedValue(null);
    await openLibrary();

    await testRouter.navigate('/professional/food/nada');

    expect(await screen.findByText('Este alimento no existe o no es tuyo.')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Guardar cambios' })).toBeNull();
  });

  it('uno del catálogo no se edita, aunque se abra su ruta a mano', async () => {
    foods.get.mockResolvedValue(CATALOG);
    await openLibrary();

    await testRouter.navigate('/professional/food/cat-1');

    expect(
      await screen.findByText(
        'Los alimentos del catálogo no se pueden editar. Crea uno propio con tus valores.',
      ),
    ).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Guardar cambios' })).toBeNull();
  });

  it('si no se puede leer, dice por qué y «Reintentar» lo vuelve a pedir', async () => {
    foods.get.mockRejectedValueOnce(new AppError('forbidden'));
    await openLibrary();

    await testRouter.navigate('/professional/food/own-1');

    expect(await screen.findByText('No tienes permiso para hacer esto.')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByRole('button', { name: 'Guardar cambios' })).toBeOnTheScreen();
    expect(foods.get).toHaveBeenCalledTimes(2);
  });

  it('mientras carga lo dice', async () => {
    foods.get.mockReturnValue(new Promise(() => undefined));
    await openLibrary();

    await testRouter.navigate('/professional/food/own-1');

    expect(await screen.findByText('Cargando el alimento…')).toBeOnTheScreen();
  });
});

describe('textos de validación del formulario', () => {
  it('cada código tiene su texto, y no sobra ninguno (el comprobador de claves no ve las compuestas)', () => {
    expect(Object.keys(library.form.validation).sort()).toEqual([...FOOD_FORM_ERROR_CODES].sort());
  });
});
