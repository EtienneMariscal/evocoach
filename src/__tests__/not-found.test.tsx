import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { testRouter } from 'expo-router/testing-library';

import '@/core/i18n';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useRecoveryStore } from '@/features/auth/hooks/recovery-store';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';
import { onboardingRepository } from '@/features/onboarding/data/onboarding-repository';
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

const onboarding = jest.mocked(onboardingRepository);

const TITLE = 'No encontramos esta pantalla';
const ACTION = 'Ir al inicio';
// Un código de invitación en una dirección mal escrita: es una credencial y no debe acabar escrito en la pantalla.
const BAD_PATH = '/no/existe/7K3M9Q2X';

beforeEach(() => {
  mockNativeSettings();
  onboarding.readState.mockReset();
  useSessionStore.setState(LOADING_SESSION);
  useRecoveryStore.setState({ pending: false });
});

// Visto en un Android real (2026-12-05): una ruta que no existe enseñaba la pantalla por defecto de Expo Router, en inglés, con
// la dirección completa y el enlace al mapa de rutas.
describe('ruta que no existe', () => {
  it('con sesión enseña una pantalla propia, sin la dirección, y «Ir al inicio» vuelve a la zona', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('u-1'));
    onboarding.readState.mockResolvedValue({ completed: true, role: 'client' });
    await renderApp('/client');
    await waitFor(() => {
      expect(screen).toHavePathname('/client');
    });
    // Un enlace en frío a una ruta de la zona pierde el destino (ADR 0017): se entra primero y se navega después.
    await testRouter.navigate(BAD_PATH);

    expect(await screen.findByRole('header', { name: TITLE })).toBeOnTheScreen();
    expect(
      screen.getByText('El enlace no es válido o esa pantalla ya no existe.'),
    ).toBeOnTheScreen();
    expect(
      screen.queryByText(/7K3M9Q2X|\/no\/existe|Unmatched|Sitemap|could not be found/i),
    ).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: ACTION }));

    await waitFor(() => {
      expect(screen).toHavePathname('/client');
    });
    expect(screen.queryByRole('header', { name: TITLE })).toBeNull();
  });

  it('una dirección mala dentro de una zona (/client/nope) también cae en la pantalla propia', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('u-1'));
    onboarding.readState.mockResolvedValue({ completed: true, role: 'client' });
    await renderApp('/client');
    await waitFor(() => {
      expect(screen).toHavePathname('/client');
    });
    await testRouter.navigate('/client/nope');

    expect(await screen.findByRole('header', { name: TITLE })).toBeOnTheScreen();
    expect(screen.queryByText(/Unmatched|Sitemap|could not be found/i)).toBeNull();
  });

  it('sin sesión también, y «Ir al inicio» lleva al acceso', async () => {
    useSessionStore.getState().applySession(null);
    await renderApp(BAD_PATH);

    expect(await screen.findByRole('header', { name: TITLE })).toBeOnTheScreen();
    expect(screen.queryByText(/7K3M9Q2X/)).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: ACTION }));

    await waitFor(() => {
      expect(screen).toHavePathname('/login');
    });
  });
});
