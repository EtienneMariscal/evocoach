import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { testRouter } from 'expo-router/testing-library';

import '@/core/i18n';
import { getLogContext, resetLogContext } from '@/core/logging';
import { writeDevicePreference } from '@/core/storage/device-preferences';
import { authRepository } from '@/features/auth/data/auth-repository';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useRecoveryStore } from '@/features/auth/hooks/recovery-store';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';
import { useToastStore } from '@/features/feedback/hooks/toast-store';
import { onboardingRepository } from '@/features/onboarding/data/onboarding-repository';
import { useOnboardingDraft } from '@/features/onboarding/hooks/onboarding-draft-store';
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
jest.mock('@/features/auth/data/auth-repository', () => ({
  authRepository: { signOut: jest.fn() },
}));
jest.mock('@/core/storage/device-preferences', () => ({
  readDevicePreference: jest.fn(),
  writeDevicePreference: jest.fn(),
}));

const onboarding = jest.mocked(onboardingRepository);
const auth = jest.mocked(authRepository);
const writePreference = jest.mocked(writeDevicePreference);

type Role = 'professional' | 'client';

/** Abre los ajustes de cada zona como lo haría una persona con sesión y el alta completa. */
async function openSettings(role: Role) {
  useSessionStore.getState().applySession(fakeAuthSession('u-1'));
  onboarding.readState.mockResolvedValue({ completed: true, role });
  const app = await renderApp(`/${role}`);
  await waitFor(() => {
    expect(screen).toHavePathname(`/${role}`);
  });
  await testRouter.navigate(`/${role}/settings`);
  await screen.findByRole('header', { name: 'Apariencia' });
  return app;
}

beforeEach(() => {
  mockNativeSettings();
  onboarding.readState.mockReset();
  auth.signOut.mockReset().mockResolvedValue({ ok: true });
  writePreference.mockReset().mockResolvedValue(undefined);
  useSessionStore.setState(LOADING_SESSION);
  useRecoveryStore.setState({ pending: false });
  useOnboardingDraft.getState().reset();
  useToastStore.setState({ toast: null });
  resetLogContext();
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('ajustes (T2.12)', () => {
  describe.each<Role>(['professional', 'client'])('zona «%s»', (role) => {
    it('tiene apariencia, idioma y cuenta', async () => {
      await openSettings(role);

      expect(screen.getByRole('header', { name: 'Apariencia' })).toBeOnTheScreen();
      expect(screen.getByRole('header', { name: 'Idioma' })).toBeOnTheScreen();
      expect(screen.getByRole('header', { name: 'Cuenta' })).toBeOnTheScreen();
      expect(screen.getByRole('button', { name: 'Cerrar sesión' })).toBeOnTheScreen();
    });

    it('enlaza la ayuda, los términos y la política de privacidad (T9.8 y T9.1)', async () => {
      await openSettings(role);

      expect(screen.getByRole('header', { name: 'Ayuda e información legal' })).toBeOnTheScreen();
      expect(screen.getByRole('button', { name: 'Ayuda y contacto' })).toBeEnabled();
      expect(screen.getByRole('button', { name: 'Términos de uso' })).toBeEnabled();
      expect(screen.getByRole('button', { name: 'Política de privacidad' })).toBeEnabled();
    });
  });

  describe('apariencia', () => {
    it('ofrece las tres opciones y por defecto sigue al dispositivo', async () => {
      await openSettings('client');

      // El grupo no es «accesible» por sí mismo (si lo fuera, TalkBack lo leería como un solo bloque): se busca por su etiqueta.
      expect(screen.getByLabelText('Apariencia')).toBeOnTheScreen();
      expect(screen.getByRole('radio', { name: 'Igual que el dispositivo' })).toBeChecked();
      expect(screen.getByRole('radio', { name: 'Claro' })).not.toBeChecked();
      expect(screen.getByRole('radio', { name: 'Oscuro' })).not.toBeChecked();
    });

    it('al elegir una opción la marca y la guarda en el dispositivo', async () => {
      await openSettings('professional');

      await fireEvent.press(screen.getByRole('radio', { name: 'Oscuro' }));

      expect(screen.getByRole('radio', { name: 'Oscuro' })).toBeChecked();
      expect(screen.getByRole('radio', { name: 'Igual que el dispositivo' })).not.toBeChecked();
      expect(writePreference).toHaveBeenCalledWith('theme', 'dark');
    });

    it('cada opción guarda su valor', async () => {
      await openSettings('client');

      await fireEvent.press(screen.getByRole('radio', { name: 'Claro' }));
      await fireEvent.press(screen.getByRole('radio', { name: 'Igual que el dispositivo' }));

      expect(writePreference.mock.calls).toEqual([
        ['theme', 'light'],
        ['theme', 'system'],
      ]);
    });
  });

  describe('idioma', () => {
    it('enseña el idioma de la app, sin poder cambiarlo todavía', async () => {
      await openSettings('client');

      expect(screen.getByText('Español')).toBeOnTheScreen();
    });
  });

  describe('cuenta', () => {
    it('enseña con qué correo se ha iniciado la sesión', async () => {
      await openSettings('client');

      expect(screen.getByText('Sesión iniciada con')).toBeOnTheScreen();
      expect(screen.getByText('ana@example.com')).toBeOnTheScreen();
    });

    it('cerrar sesión limpia la caché y lleva al acceso (criterio de aceptación de T2.12)', async () => {
      const { queryClient } = await openSettings('client');
      queryClient.setQueryData(['plans', 'u-1', 'activo'], { nombre: 'Plan de prueba' });

      await fireEvent.press(screen.getByRole('button', { name: 'Cerrar sesión' }));
      expect(auth.signOut).toHaveBeenCalledTimes(1);
      // La sesión la cierra Supabase y avisa al store: aquí se hace lo mismo que él.
      await act(async () => {
        useSessionStore.getState().applySession(null);
      });

      await waitFor(() => {
        expect(screen).toHavePathname('/login');
      });
      expect(queryClient.getQueryData(['plans', 'u-1', 'activo'])).toBeUndefined();
      // Las consultas de la pantalla de acceso (sin datos) se vuelven a crear solas; lo que no puede quedar es nada con datos.
      const withData = queryClient
        .getQueryCache()
        .getAll()
        .filter((query) => query.state.data !== undefined);
      expect(withData).toHaveLength(0);
    });

    it('la caché no se vacía mientras la sesión sigue abierta (por ejemplo, si cerrarla falla)', async () => {
      const { queryClient } = await openSettings('client');
      queryClient.setQueryData(['plans', 'u-1', 'activo'], { nombre: 'Plan de prueba' });
      auth.signOut.mockResolvedValueOnce({ ok: false, error: 'network' });

      await fireEvent.press(screen.getByRole('button', { name: 'Cerrar sesión' }));
      expect(
        await screen.findByText('No hay conexión. Comprueba tu red e inténtalo de nuevo.'),
      ).toBeOnTheScreen();

      expect(queryClient.getQueryData(['plans', 'u-1', 'activo'])).toEqual({
        nombre: 'Plan de prueba',
      });
      expect(screen).toHavePathname('/client/settings');
    });
  });

  describe('etiqueta de rol de los registros (ADR 0024)', () => {
    it.each<Role>(['professional', 'client'])(
      'dentro de la zona «%s» se anota su rol y al cerrar la sesión se quita',
      async (role) => {
        await openSettings(role);
        expect(getLogContext().role).toBe(role);

        await act(async () => {
          useSessionStore.getState().applySession(null);
        });

        await waitFor(() => {
          expect(getLogContext().role).toBeNull();
        });
      },
    );
  });
});
