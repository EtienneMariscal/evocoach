import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { testRouter } from 'expo-router/testing-library';

import '@/core/i18n';
import { AppError } from '@/core/errors';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useRecoveryStore } from '@/features/auth/hooks/recovery-store';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';
import { useToastStore } from '@/features/feedback/hooks/toast-store';
import { foodsRepository } from '@/features/library/data/foods-repository';
import { FOOD_SEARCH_LIMIT, type Food } from '@/features/library/domain/food';
import { onboardingRepository } from '@/features/onboarding/data/onboarding-repository';
import { renderApp } from '@/testing/render-app';
import { mockNativeSettings } from '@/ui/test-utils';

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

const foods = jest.mocked(foodsRepository);
const onboarding = jest.mocked(onboardingRepository);

const SEARCH_LABEL = 'Buscar alimento';

function food(id: string, name: string, overrides: Partial<Food> = {}): Food {
  return {
    id,
    name,
    brand: null,
    kcal: 52.4,
    proteinG: 0.3,
    carbsG: 13.8,
    fatG: 0.2,
    fiberG: 2.4,
    source: 'bedca',
    isOwn: false,
    ...overrides,
  };
}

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
}

beforeEach(() => {
  mockNativeSettings();
  foods.search.mockReset().mockResolvedValue([]);
  onboarding.readState.mockReset();
  useSessionStore.setState(LOADING_SESSION);
  useRecoveryStore.setState({ pending: false });
  useToastStore.setState({ toast: null });
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('pantalla Alimentos (T4.2)', () => {
  it('sin alimentos lo dice, y la primera búsqueda es la del texto vacío', async () => {
    await openLibrary();

    expect(await screen.findByText('Todavía no hay alimentos en tu biblioteca.')).toBeOnTheScreen();
    expect(screen.getByText('0 alimentos')).toBeOnTheScreen();
    expect(foods.search).toHaveBeenCalledTimes(1);
    expect(foods.search).toHaveBeenCalledWith('');
  });

  it('mientras carga lo dice', async () => {
    foods.search.mockReturnValue(new Promise(() => undefined));

    await openLibrary();

    expect(await screen.findByText('Cargando alimentos…')).toBeOnTheScreen();
    expect(screen.queryByText(/^\d+ alimentos?$/)).toBeNull();
  });

  it('enseña cada alimento con sus macros por 100 g (la coma decimal, las kcal sin decimales) y cuántos hay', async () => {
    foods.search.mockResolvedValue([food('1', 'Manzana'), food('2', 'Pera', { kcal: 57 })]);

    await openLibrary();

    expect(await screen.findByText('2 alimentos')).toBeOnTheScreen();
    expect(screen.getByText('Manzana')).toBeOnTheScreen();
    expect(
      within(screen.getByTestId('food-1')).getByText(
        '52 kcal · Proteínas 0,3 g · Carbohidratos 13,8 g · Grasas 0,2 g',
      ),
    ).toBeOnTheScreen();
    expect(
      within(screen.getByTestId('food-2')).getByText(
        '57 kcal · Proteínas 0,3 g · Carbohidratos 13,8 g · Grasas 0,2 g',
      ),
    ).toBeOnTheScreen();
  });

  it('con un solo alimento el contador va en singular', async () => {
    foods.search.mockResolvedValue([food('1', 'Manzana')]);

    await openLibrary();

    expect(await screen.findByText('1 alimento')).toBeOnTheScreen();
  });

  it('la marca va junto al nombre, y «Propio» solo en los alimentos del profesional', async () => {
    foods.search.mockResolvedValue([
      food('1', 'Yogur natural', { brand: 'Danone' }),
      food('2', 'Mi tortilla', { source: 'custom', isOwn: true }),
    ]);

    await openLibrary();

    expect(await screen.findByText('Yogur natural · Danone')).toBeOnTheScreen();
    expect(within(screen.getByTestId('food-1')).queryByText('Propio')).toBeNull();
    expect(within(screen.getByTestId('food-2')).getByText('Propio')).toBeOnTheScreen();
  });

  describe('búsqueda', () => {
    it('espera a que se deje de escribir: una sola consulta con el texto final, tal como se escribió', async () => {
      await openLibrary();
      await screen.findByText('0 alimentos');
      foods.search.mockClear();

      for (const text of ['P', 'PI', 'PIÑ', 'PIÑA']) {
        await fireEvent.changeText(screen.getByLabelText(SEARCH_LABEL), text);
      }

      await waitFor(() => {
        expect(foods.search).toHaveBeenCalledWith('PIÑA');
      });
      // Las tildes y las mayúsculas las resuelve la base de datos: el cliente no quita nada.
      expect(foods.search).toHaveBeenCalledTimes(1);
    });

    it('espacios de más no cambian la búsqueda: «pollo  » y «pollo» comparten consulta', async () => {
      foods.search.mockResolvedValue([food('1', 'Pollo')]);
      await openLibrary();
      await screen.findByText('Pollo');
      foods.search.mockClear();

      await fireEvent.changeText(screen.getByLabelText(SEARCH_LABEL), '  pollo   ');
      await waitFor(() => {
        expect(foods.search).toHaveBeenCalledWith('pollo');
      });
      await fireEvent.changeText(screen.getByLabelText(SEARCH_LABEL), 'pollo');
      // `renderApp` usa timers falsos: se deja pasar de sobra el retraso de la búsqueda (250 ms).
      await act(async () => {
        await jest.advanceTimersByTimeAsync(500);
      });

      expect(foods.search).toHaveBeenCalledTimes(1);
    });

    it('enseña lo que devuelve la búsqueda y actualiza el contador', async () => {
      foods.search.mockImplementation((query: string) =>
        Promise.resolve(
          query === 'pina' ? [food('1', 'Piña')] : [food('1', 'Piña'), food('2', 'Pera')],
        ),
      );
      await openLibrary();
      await screen.findByText('2 alimentos');

      await fireEvent.changeText(screen.getByLabelText(SEARCH_LABEL), 'pina');

      expect(await screen.findByText('1 alimento')).toBeOnTheScreen();
      expect(screen.queryByText('Pera')).toBeNull();
    });

    it('mientras llega la respuesta de un texto nuevo dice «Buscando…» y no vacía la lista', async () => {
      foods.search.mockResolvedValueOnce([food('1', 'Manzana')]);
      foods.search.mockReturnValue(new Promise(() => undefined));
      await openLibrary();
      await screen.findByText('Manzana');

      await fireEvent.changeText(screen.getByLabelText(SEARCH_LABEL), 'pera');
      // Antes del retraso ya dice «Buscando…»; la prueba pasa del retraso (`renderApp` usa timers falsos) para comprobar también
      // el caso de la consulta lanzada y sin respuesta, que es donde la lista anterior sigue siendo la que se ve.
      await act(async () => {
        await jest.advanceTimersByTimeAsync(300);
      });

      expect(foods.search).toHaveBeenLastCalledWith('pera');
      expect(await screen.findByText('Buscando…')).toBeOnTheScreen();
      expect(screen.getByText('Manzana')).toBeOnTheScreen();
      expect(screen.queryByText(/^\d+ alimentos?$/)).toBeNull();
    });

    it('sin coincidencias lo dice, y borrar el texto devuelve la lista', async () => {
      foods.search.mockImplementation((query: string) =>
        Promise.resolve(query === '' ? [food('1', 'Manzana')] : []),
      );
      await openLibrary();
      await screen.findByText('Manzana');

      await fireEvent.changeText(screen.getByLabelText(SEARCH_LABEL), 'zzz');

      expect(
        await screen.findByText('Ningún alimento coincide con la búsqueda.'),
      ).toBeOnTheScreen();
      expect(screen.getByText('0 alimentos')).toBeOnTheScreen();

      await fireEvent.changeText(screen.getByLabelText(SEARCH_LABEL), '');

      expect(await screen.findByText('Manzana')).toBeOnTheScreen();
      expect(screen.queryByText('Ningún alimento coincide con la búsqueda.')).toBeNull();
    });
  });

  describe('si hay más de los que caben', () => {
    it('con el tope lleno avisa de que hay que afinar el texto', async () => {
      foods.search.mockResolvedValue(
        Array.from({ length: FOOD_SEARCH_LIMIT }, (_, index) =>
          food(String(index), `Alimento ${index}`),
        ),
      );

      await openLibrary();

      expect(await screen.findByText(`${FOOD_SEARCH_LIMIT} alimentos`)).toBeOnTheScreen();
      expect(
        screen.getByText('Hay más alimentos: escribe más letras para afinar la búsqueda.'),
      ).toBeOnTheScreen();
    });

    it('con uno menos que el tope no avisa', async () => {
      foods.search.mockResolvedValue(
        Array.from({ length: FOOD_SEARCH_LIMIT - 1 }, (_, index) =>
          food(String(index), `Alimento ${index}`),
        ),
      );

      await openLibrary();

      expect(await screen.findByText(`${FOOD_SEARCH_LIMIT - 1} alimentos`)).toBeOnTheScreen();
      expect(
        screen.queryByText('Hay más alimentos: escribe más letras para afinar la búsqueda.'),
      ).toBeNull();
    });
  });

  describe('atribución de Open Food Facts (licencia ODbL)', () => {
    const ATTRIBUTION =
      'Parte de los alimentos proceden de Open Food Facts (© Open Food Facts contributors, licencia ODbL).';

    it('si algún alimento de la lista es de Open Food Facts, lo cita', async () => {
      foods.search.mockResolvedValue([
        food('1', 'Manzana'),
        food('2', 'Yogur natural', { source: 'off' }),
      ]);

      await openLibrary();

      expect(await screen.findByText('Yogur natural')).toBeOnTheScreen();
      expect(screen.getByText(ATTRIBUTION)).toBeOnTheScreen();
    });

    it('sin ninguno de esa fuente no la enseña', async () => {
      foods.search.mockResolvedValue([
        food('1', 'Manzana'),
        food('2', 'Mi tortilla', { source: 'custom', isOwn: true }),
      ]);

      await openLibrary();

      expect(await screen.findByText('Manzana')).toBeOnTheScreen();
      expect(screen.queryByText(ATTRIBUTION)).toBeNull();
    });
  });

  describe('fallos', () => {
    it('si no se puede leer, dice por qué y «Reintentar» lo vuelve a pedir', async () => {
      foods.search.mockRejectedValueOnce(new AppError('forbidden'));
      foods.search.mockResolvedValue([food('1', 'Manzana')]);

      await openLibrary();

      expect(await screen.findByText('No tienes permiso para hacer esto.')).toBeOnTheScreen();
      await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));

      expect(await screen.findByText('Manzana')).toBeOnTheScreen();
      expect(foods.search).toHaveBeenCalledTimes(2);
    });

    it('un refresco que falla con la lista cargada la deja y avisa con el texto del código', async () => {
      foods.search.mockResolvedValueOnce([food('1', 'Manzana')]);
      foods.search.mockRejectedValue(new AppError('forbidden'));
      await openLibrary();
      await screen.findByText('Manzana');

      // «Tirar para refrescar»: el RefreshControl de la lista (RNTL lo expone en `refreshControl`).
      const { refreshControl } = screen.getByTestId('foods-list').props;
      await act(async () => {
        refreshControl.props.onRefresh();
      });

      expect(await screen.findByText('No tienes permiso para hacer esto.')).toBeOnTheScreen();
      expect(
        within(screen.getByTestId('toast')).queryByRole('button', { name: 'Reintentar' }),
      ).toBeNull();
      expect(screen.getByText('Manzana')).toBeOnTheScreen();
    });
  });
});
