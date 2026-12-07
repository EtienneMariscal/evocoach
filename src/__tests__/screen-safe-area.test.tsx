import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { testRouter } from 'expo-router/testing-library';

import '@/core/i18n';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useRecoveryStore } from '@/features/auth/hooks/recovery-store';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';
import { foodsRepository } from '@/features/library/data/foods-repository';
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
jest.mock('@/features/links/data/links-repository', () => ({
  linksRepository: {
    myProfessional: jest.fn().mockResolvedValue(null),
    redeem: jest.fn(),
    endLink: jest.fn(),
  },
}));
jest.mock('@/features/today/data/today-repository', () => ({
  todayRepository: { activeDiet: jest.fn().mockResolvedValue(null) },
}));
jest.mock('@/features/workouts/data/routine-repository', () => ({
  routineRepository: { activeRoutine: jest.fn().mockResolvedValue(null) },
}));

const foods = jest.mocked(foodsRepository);
const onboarding = jest.mocked(onboardingRepository);

type Role = 'professional' | 'client';

/**
 * Los lados que protege la zona segura de la pantalla que contiene a un elemento: los del `SafeAreaView` nativo más cercano
 * que no están en `off`, ordenados (importa cuáles son, no su orden).
 */
function edgesAround(element: ReturnType<typeof screen.getByRole>): string[] {
  let node = element.parent;
  while (node !== null) {
    const record: unknown = node.props.edges;
    if (typeof record === 'object' && record !== null && !Array.isArray(record)) {
      return Object.entries(record)
        .filter(([, mode]) => mode !== 'off')
        .map(([edge]) => edge)
        .sort();
    }
    node = node.parent;
  }
  throw new Error('El elemento no está dentro de un SafeAreaView');
}

async function signInAs(role: Role) {
  useSessionStore.getState().applySession(fakeAuthSession('u-1'));
  onboarding.readState.mockResolvedValue({ completed: true, role });
  await renderApp(`/${role}`);
  await waitFor(() => {
    expect(screen).toHavePathname(`/${role}`);
  });
}

beforeEach(() => {
  mockNativeSettings();
  foods.search.mockReset().mockResolvedValue([]);
  onboarding.readState.mockReset();
  useSessionStore.setState(LOADING_SESSION);
  useRecoveryStore.setState({ pending: false });
});

// Prueba de lo visto en un Android real (2026-12-05): con el margen de seguridad completo en TODAS las pantallas, las pestañas
// tenían 90 px de más bajo la cabecera y una franja muerta de 130 px sobre la barra de pestañas, donde el contenido se cortaba.
describe('zona segura de Screen dentro de la app real', () => {
  it.each<Role>(['client', 'professional'])(
    'una pestaña del %s (cabecera y barra de pestañas) solo se protege por los lados',
    async (role) => {
      await signInAs(role);
      // Un enlace en frío a una ruta de la zona pierde el destino (ADR 0017): se entra primero y se navega después.
      await testRouter.navigate(`/${role}/settings`);

      const title = await screen.findByRole('header', { name: 'Apariencia' });

      expect(edgesAround(title)).toEqual(['left', 'right']);
    },
  );

  it('una pantalla de pila con cabecera (formulario del profesional) no suma el margen de arriba, pero sí el de abajo', async () => {
    await signInAs('professional');
    await testRouter.navigate('/professional/library');
    await fireEvent.press(await screen.findByRole('button', { name: 'Nuevo alimento' }));

    const name = await screen.findByLabelText('Nombre');

    expect(edgesAround(name)).toEqual(['bottom', 'left', 'right']);
  });

  it('una pantalla sin cabecera (acceso) se protege por los cuatro lados', async () => {
    useSessionStore.getState().applySession(null);
    await renderApp('/login');

    const title = await screen.findByRole('header', { name: 'Inicia sesión' });

    expect(edgesAround(title)).toEqual(['bottom', 'left', 'right', 'top']);
  });
});
