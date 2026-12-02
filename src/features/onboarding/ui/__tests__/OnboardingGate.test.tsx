import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { Text } from 'react-native';

import '@/core/i18n';
import { createTestQueryClient, QueryTestProvider } from '@/core/query/test-utils';
import { authRepository } from '@/features/auth/data/auth-repository';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';
import { mockNativeSettings, renderThemed } from '@/ui/test-utils';

import { onboardingRepository } from '../../data/onboarding-repository';
import { OnboardingError } from '../../domain/onboarding-error';
import { useOnboardingDraft } from '../../hooks/onboarding-draft-store';
import { OnboardingGate, type OnboardingGateMode } from '../OnboardingGate';

const mockRedirect = jest.fn();

jest.mock('expo-router', () => ({
  Redirect: ({ href }: { href: string }) => {
    mockRedirect(href);
    return null;
  },
}));
jest.mock('../../data/onboarding-repository', () => ({
  onboardingRepository: {
    readState: jest.fn(),
    previewInvitation: jest.fn(),
    completeOnboarding: jest.fn(),
    recordConsent: jest.fn(),
  },
}));
jest.mock('@/features/auth/data/auth-repository', () => ({
  authRepository: { signOut: jest.fn() },
}));

const repo = jest.mocked(onboardingRepository);
const auth = jest.mocked(authRepository);

const renderGate = (mode: OnboardingGateMode) =>
  renderThemed(
    <QueryTestProvider client={createTestQueryClient()}>
      <OnboardingGate mode={mode}>
        <Text>contenido</Text>
      </OnboardingGate>
    </QueryTestProvider>,
  );

beforeEach(() => {
  mockNativeSettings();
  mockRedirect.mockReset();
  repo.readState.mockReset();
  auth.signOut.mockReset().mockResolvedValue({ ok: true });
  useSessionStore.setState(LOADING_SESSION);
  useOnboardingDraft.getState().reset();
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('OnboardingGate', () => {
  describe.each<OnboardingGateMode>(['flow', 'app'])('modo «%s»', (mode) => {
    it('sin sesión manda al acceso y vacía el borrador', async () => {
      useSessionStore.getState().applySession(null);
      useOnboardingDraft.getState().chooseRole('client');

      await renderGate(mode);

      expect(mockRedirect).toHaveBeenCalledWith('/login');
      expect(screen.queryByText('contenido')).toBeNull();
      expect(useOnboardingDraft.getState().role).toBeNull();
    });

    it('mientras lee el perfil enseña la carga y no pinta el contenido', async () => {
      useSessionStore.getState().applySession(fakeAuthSession('u-1'));
      repo.readState.mockReturnValue(new Promise(() => undefined));

      await renderGate(mode);

      expect(screen.getByText('Cargando tu cuenta…')).toBeTruthy();
      expect(screen.queryByText('contenido')).toBeNull();
      expect(mockRedirect).not.toHaveBeenCalled();
    });

    it('si no puede leer el perfil, enseña el fallo y deja reintentar', async () => {
      useSessionStore.getState().applySession(fakeAuthSession('u-1'));
      // Un fallo de red se reintenta dos veces con espera antes de rendirse; el resto, no.
      repo.readState.mockRejectedValueOnce(new OnboardingError('forbidden'));

      await renderGate(mode);

      expect(await screen.findByText('No se pudo cargar tu cuenta')).toBeTruthy();
      expect(screen.getByText('No tienes permiso para hacer esto.')).toBeTruthy();
      expect(screen.queryByText('contenido')).toBeNull();

      repo.readState.mockResolvedValue({ completed: true, role: 'client' });
      await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));

      await waitFor(() => {
        expect(repo.readState).toHaveBeenCalledTimes(2);
      });
    });

    it('si no puede leer el perfil, deja cerrar la sesión', async () => {
      useSessionStore.getState().applySession(fakeAuthSession('u-1'));
      repo.readState.mockRejectedValue(new OnboardingError('unknown'));

      await renderGate(mode);
      await screen.findByText('No se pudo cargar tu cuenta');
      await fireEvent.press(screen.getByRole('button', { name: 'Cerrar sesión' }));

      expect(auth.signOut).toHaveBeenCalledTimes(1);
    });
  });

  describe('alta pendiente', () => {
    beforeEach(() => {
      useSessionStore.getState().applySession(fakeAuthSession('u-1'));
      repo.readState.mockResolvedValue({ completed: false, role: null });
    });

    it('«flow» deja ver las pantallas del alta', async () => {
      await renderGate('flow');

      expect(await screen.findByText('contenido')).toBeTruthy();
      expect(mockRedirect).not.toHaveBeenCalled();
    });

    it('«app» manda a la elección del rol', async () => {
      await renderGate('app');

      await waitFor(() => {
        expect(mockRedirect).toHaveBeenCalledWith('/role');
      });
      expect(screen.queryByText('contenido')).toBeNull();
    });

    it('no vacía el borrador mientras la persona rellena el alta', async () => {
      useOnboardingDraft.getState().chooseRole('client');

      await renderGate('flow');
      await screen.findByText('contenido');

      expect(useOnboardingDraft.getState().role).toBe('client');
    });
  });

  describe('alta completa', () => {
    beforeEach(() => {
      useSessionStore.getState().applySession(fakeAuthSession('u-1'));
      repo.readState.mockResolvedValue({ completed: true, role: 'professional' });
    });

    it('«flow» manda a la pantalla de inicio', async () => {
      await renderGate('flow');

      await waitFor(() => {
        expect(mockRedirect).toHaveBeenCalledWith('/');
      });
      expect(screen.queryByText('contenido')).toBeNull();
    });

    it('«app» deja ver la app', async () => {
      await renderGate('app');

      expect(await screen.findByText('contenido')).toBeTruthy();
      expect(mockRedirect).not.toHaveBeenCalled();
    });

    it('vacía el borrador', async () => {
      useOnboardingDraft.getState().chooseRole('client');
      useOnboardingDraft.getState().markConsentRecorded('terms', true);

      await renderGate('flow');

      await waitFor(() => {
        expect(useOnboardingDraft.getState().role).toBeNull();
      });
      expect(useOnboardingDraft.getState().recordedConsents).toEqual({});
    });
  });
});
