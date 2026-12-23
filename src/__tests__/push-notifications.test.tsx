import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { testRouter } from 'expo-router/testing-library';
import { AppState } from 'react-native';

import '@/core/i18n';
import { AppError } from '@/core/errors';
import {
  getPushDevice,
  getPushPermission,
  openNotificationSettings,
  requestPushPermission,
} from '@/core/notifications';
import { authRepository } from '@/features/auth/data/auth-repository';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useRecoveryStore } from '@/features/auth/hooks/recovery-store';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';
import { useToastStore } from '@/features/feedback/hooks/toast-store';
import { pushTokensRepository } from '@/features/notifications/data/push-tokens-repository';
import { usePushRegistration } from '@/features/notifications/hooks/push-registration-store';
import { onboardingRepository } from '@/features/onboarding/data/onboarding-repository';
import { renderApp } from '@/testing/render-app';
import { mockNativeSettings } from '@/ui/test-utils';

jest.mock('@/core/notifications', () => ({
  PUSH_CHANNEL_ID: 'default',
  getPushPermission: jest.fn(),
  requestPushPermission: jest.fn(),
  getPushDevice: jest.fn(),
  openNotificationSettings: jest.fn(),
  useNotificationTap: () => null,
}));
jest.mock('@/features/notifications/data/push-tokens-repository', () => ({
  pushTokensRepository: { register: jest.fn(), revoke: jest.fn() },
}));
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

const readPermission = jest.mocked(getPushPermission);
const askPermission = jest.mocked(requestPushPermission);
const device = jest.mocked(getPushDevice);
const openSettings = jest.mocked(openNotificationSettings);
const repo = jest.mocked(pushTokensRepository);
const onboarding = jest.mocked(onboardingRepository);
const auth = jest.mocked(authRepository);

const TOKEN = 'ExponentPushToken[abcdefghijklmnop]';

type Role = 'professional' | 'client';

/** Abre los ajustes de cada zona como lo haría una persona con sesión y el alta completa. */
async function openSettingsScreen(role: Role) {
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
  readPermission.mockReset().mockResolvedValue('undetermined');
  askPermission.mockReset().mockResolvedValue('granted');
  device.mockReset().mockResolvedValue({ token: TOKEN, platform: 'android' });
  openSettings.mockReset().mockResolvedValue(undefined);
  repo.register.mockReset().mockResolvedValue('row-1');
  repo.revoke.mockReset().mockResolvedValue(undefined);
  useSessionStore.setState(LOADING_SESSION);
  useRecoveryStore.setState({ pending: false });
  useToastStore.setState({ toast: null });
  usePushRegistration.getState().reset();
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('avisos del dispositivo (T8.5)', () => {
  describe.each<Role>(['professional', 'client'])('zona «%s»', (role) => {
    it('la tarjeta está en los ajustes y, sin permiso, explica para qué sirve y ofrece activarlos', async () => {
      await openSettingsScreen(role);

      expect(await screen.findByRole('header', { name: 'Avisos' })).toBeOnTheScreen();
      expect(screen.getByRole('button', { name: 'Activar avisos' })).toBeOnTheScreen();
      expect(screen.getByText(/Activa los avisos para enterarte/)).toBeOnTheScreen();
      // El permiso se pide al pulsar, nunca al abrir la pantalla.
      expect(askPermission).not.toHaveBeenCalled();
      expect(repo.register).not.toHaveBeenCalled();
    });

    it('«Activar avisos» pide el permiso, registra el dispositivo y lo dice', async () => {
      await openSettingsScreen(role);

      await fireEvent.press(await screen.findByRole('button', { name: 'Activar avisos' }));

      expect(await screen.findByText('Avisos activados en este dispositivo.')).toBeOnTheScreen();
      expect(askPermission).toHaveBeenCalledWith('Avisos de evocoach');
      expect(repo.register).toHaveBeenCalledWith({ token: TOKEN, platform: 'android' });
      expect(screen.queryByRole('button', { name: 'Activar avisos' })).toBeNull();
    });
  });

  it('mientras lee el permiso lo dice, sin botones', async () => {
    readPermission.mockReturnValue(new Promise(() => undefined));

    await openSettingsScreen('client');

    expect(await screen.findByText('Comprobando los avisos…')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Activar avisos' })).toBeNull();
  });

  it('con el permiso dado y el registro en curso lo dice, sin botones', async () => {
    readPermission.mockResolvedValue('granted');
    let finish!: (id: string) => void;
    repo.register.mockReturnValue(
      new Promise<string>((resolve) => {
        finish = resolve;
      }),
    );

    await openSettingsScreen('client');

    expect(await screen.findByText('Activando los avisos en este dispositivo…')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Activar avisos' })).toBeNull();
    expect(screen.queryByText('Avisos activados en este dispositivo.')).toBeNull();
    // El registro pendiente se termina para no dejar estado suelto en el módulo para las pruebas siguientes.
    await act(async () => {
      finish('row-1');
    });
    expect(await screen.findByText('Avisos activados en este dispositivo.')).toBeOnTheScreen();
  });

  it('con el permiso ya concedido de antes, registra el dispositivo sin pedir nada y lo dice', async () => {
    readPermission.mockResolvedValue('granted');

    await openSettingsScreen('client');

    expect(await screen.findByText('Avisos activados en este dispositivo.')).toBeOnTheScreen();
    expect(askPermission).not.toHaveBeenCalled();
    expect(repo.register).toHaveBeenCalledTimes(1);
  });

  it('con el permiso bloqueado explica que se activa desde los ajustes del móvil y los abre', async () => {
    readPermission.mockResolvedValue('blocked');
    await openSettingsScreen('client');

    expect(
      await screen.findByText(/Los avisos están desactivados en los ajustes del móvil/),
    ).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Activar avisos' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Abrir ajustes del móvil' }));

    expect(openSettings).toHaveBeenCalledTimes(1);
  });

  it('si se niega el permiso la tarjeta sigue ofreciendo activarlos y no avisa de ningún error', async () => {
    askPermission.mockResolvedValue('denied');
    await openSettingsScreen('client');

    await fireEvent.press(await screen.findByRole('button', { name: 'Activar avisos' }));

    await waitFor(() => {
      expect(askPermission).toHaveBeenCalledTimes(1);
    });
    expect(screen.getByRole('button', { name: 'Activar avisos' })).toBeOnTheScreen();
    expect(repo.register).not.toHaveBeenCalled();
    expect(useToastStore.getState().toast).toBeNull();
  });

  it('si el sistema no da el token, avisa con su texto y deja reintentar', async () => {
    device.mockRejectedValueOnce(new AppError('push_unavailable'));
    await openSettingsScreen('client');

    await fireEvent.press(await screen.findByRole('button', { name: 'Activar avisos' }));

    expect(
      await screen.findByText(
        'No se han podido activar los avisos en este dispositivo. Inténtalo de nuevo.',
      ),
    ).toBeOnTheScreen();
    expect(
      await screen.findByText('No se ha podido registrar este dispositivo para recibir avisos.'),
    ).toBeOnTheScreen();
    // El fallo se anuncia como alerta al lector de pantalla, no solo se pinta en rojo.
    expect(
      screen.getByRole('alert', {
        name: 'No se ha podido registrar este dispositivo para recibir avisos.',
      }),
    ).toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId('notifications-retry'));

    expect(await screen.findByText('Avisos activados en este dispositivo.')).toBeOnTheScreen();
    expect(repo.register).toHaveBeenCalledTimes(1);
  });

  it('si el sistema no deja ni leer el permiso, la tarjeta no se enseña', async () => {
    readPermission.mockRejectedValue(new AppError('push_unavailable'));

    await openSettingsScreen('client');

    await waitFor(() => {
      expect(readPermission).toHaveBeenCalled();
    });
    expect(screen.queryByRole('header', { name: 'Avisos' })).toBeNull();
  });

  it('al volver a la app tras activarlos en los ajustes del móvil, se registra el dispositivo', async () => {
    readPermission.mockResolvedValue('blocked');
    const listeners: ((state: string) => void)[] = [];
    jest.spyOn(AppState, 'addEventListener').mockImplementation(((
      _type: string,
      handler: (state: string) => void,
    ) => {
      listeners.push(handler);
      return { remove: () => undefined };
    }) as never);
    await openSettingsScreen('client');
    await screen.findByRole('button', { name: 'Abrir ajustes del móvil' });

    readPermission.mockResolvedValue('granted');
    await act(async () => {
      for (const listener of listeners) {
        listener('active');
      }
    });

    expect(await screen.findByText('Avisos activados en este dispositivo.')).toBeOnTheScreen();
    expect(repo.register).toHaveBeenCalledTimes(1);
  });

  describe('al cerrar la sesión', () => {
    it('se revoca el token registrado ANTES de cerrarla', async () => {
      readPermission.mockResolvedValue('granted');
      const order: string[] = [];
      repo.revoke.mockImplementation(() => {
        order.push('revoke');
        return Promise.resolve();
      });
      auth.signOut.mockImplementation(() => {
        order.push('signOut');
        return Promise.resolve({ ok: true });
      });
      await openSettingsScreen('client');
      await screen.findByText('Avisos activados en este dispositivo.');

      await fireEvent.press(screen.getByRole('button', { name: 'Cerrar sesión' }));

      await waitFor(() => {
        expect(auth.signOut).toHaveBeenCalledTimes(1);
      });
      expect(repo.revoke).toHaveBeenCalledWith(TOKEN);
      expect(order).toEqual(['revoke', 'signOut']);
    });

    it('sin avisos activados no hay nada que revocar y la sesión se cierra igual', async () => {
      await openSettingsScreen('client');
      await screen.findByRole('button', { name: 'Activar avisos' });

      await fireEvent.press(screen.getByRole('button', { name: 'Cerrar sesión' }));

      await waitFor(() => {
        expect(auth.signOut).toHaveBeenCalledTimes(1);
      });
      expect(repo.revoke).not.toHaveBeenCalled();
    });

    it('si el servidor no contesta (sin red) la sesión se cierra igual', async () => {
      readPermission.mockResolvedValue('granted');
      repo.revoke.mockRejectedValue(new AppError('network'));
      await openSettingsScreen('client');
      await screen.findByText('Avisos activados en este dispositivo.');

      await fireEvent.press(screen.getByRole('button', { name: 'Cerrar sesión' }));

      await waitFor(() => {
        expect(auth.signOut).toHaveBeenCalledTimes(1);
      });
      expect(useToastStore.getState().toast).toBeNull();
    });

    it('al irse la cuenta se vacía lo registrado en memoria', async () => {
      readPermission.mockResolvedValue('granted');
      await openSettingsScreen('client');
      await screen.findByText('Avisos activados en este dispositivo.');

      await act(async () => {
        useSessionStore.getState().applySession(null);
      });

      await waitFor(() => {
        expect(usePushRegistration.getState()).toMatchObject({
          userId: null,
          status: 'idle',
          token: null,
        });
      });
    });
  });
});
