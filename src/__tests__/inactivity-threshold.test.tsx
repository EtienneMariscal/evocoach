import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { testRouter } from 'expo-router/testing-library';

import '@/core/i18n';
import { AppError } from '@/core/errors';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useRecoveryStore } from '@/features/auth/hooks/recovery-store';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';
import { dashboardRepository } from '@/features/dashboard/data/dashboard-repository';
import { useToastStore } from '@/features/feedback/hooks/toast-store';
import { onboardingRepository } from '@/features/onboarding/data/onboarding-repository';
import { renderApp } from '@/testing/render-app';
import { mockNativeSettings } from '@/ui/test-utils';

jest.mock('@/features/dashboard/data/dashboard-repository', () => ({
  dashboardRepository: { read: jest.fn(), readThreshold: jest.fn(), saveThreshold: jest.fn() },
}));
jest.mock('@/features/onboarding/data/onboarding-repository', () => ({
  onboardingRepository: {
    readState: jest.fn(),
    previewInvitation: jest.fn(),
    completeOnboarding: jest.fn(),
    recordConsent: jest.fn(),
  },
}));

const dashboard = jest.mocked(dashboardRepository);
const onboarding = jest.mocked(onboardingRepository);

const TITLE = 'Clientes inactivos';
const SAVED_TEXT = 'Guardado. El Panel ya usa este número.';

type Role = 'professional' | 'client';

/** Abre los ajustes de cada zona como lo haría una persona con sesión y el alta completa. */
async function openSettings(role: Role = 'professional') {
  useSessionStore.getState().applySession(fakeAuthSession('pro-1'));
  onboarding.readState.mockResolvedValue({ completed: true, role });
  await renderApp(`/${role}`);
  await waitFor(() => {
    expect(screen).toHavePathname(`/${role}`);
  });
  await testRouter.navigate(`/${role}/settings`);
  await screen.findByRole('header', { name: 'Apariencia' });
}

const input = () => screen.getByTestId('inactivity-threshold-input');
const saveButton = () => screen.getByTestId('inactivity-threshold-save');
const type = (text: string) => fireEvent.changeText(input(), text);

beforeEach(() => {
  mockNativeSettings();
  dashboard.read.mockReset().mockResolvedValue([]);
  dashboard.readThreshold.mockReset().mockResolvedValue(3);
  dashboard.saveThreshold.mockReset().mockImplementation((_userId, days) => Promise.resolve(days));
  onboarding.readState.mockReset();
  useSessionStore.setState(LOADING_SESSION);
  useRecoveryStore.setState({ pending: false });
  useToastStore.setState({ toast: null });
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('umbral de inactividad del profesional (T8.4)', () => {
  describe('la tarjeta', () => {
    it('está en los ajustes del profesional, con el valor guardado y el botón desactivado', async () => {
      dashboard.readThreshold.mockResolvedValue(5);
      await openSettings();

      expect(await screen.findByRole('header', { name: TITLE })).toBeOnTheScreen();
      await screen.findByTestId('inactivity-threshold-input');
      expect(
        screen.getByText(
          'Un cliente se marca como inactivo en el Panel cuando lleva este número de días, o más, sin registrar nada.',
        ),
      ).toBeOnTheScreen();
      expect(input()).toHaveDisplayValue('5');
      expect(screen.getByText('Un número entero de 1 a 30.')).toBeOnTheScreen();
      expect(saveButton()).toBeDisabled();
      expect(screen.queryByTestId('inactivity-threshold-saved')).toBeNull();
      expect(dashboard.readThreshold).toHaveBeenCalledWith('pro-1');
    });

    it('el campo admite como mucho tres caracteres y es numérico', async () => {
      await openSettings();
      await screen.findByTestId('inactivity-threshold-input');

      expect(input().props.maxLength).toBe(3);
      expect(input().props.inputMode).toBe('numeric');
    });

    it('el cliente no la tiene y su ajuste no se lee', async () => {
      await openSettings('client');

      expect(screen.queryByTestId('inactivity-threshold')).toBeNull();
      expect(screen.queryByRole('header', { name: TITLE })).toBeNull();
      expect(dashboard.readThreshold).not.toHaveBeenCalled();
    });

    it('mientras lee, lo dice y no enseña el campo', async () => {
      dashboard.readThreshold.mockReturnValue(new Promise(() => undefined));
      await openSettings();

      expect(await screen.findByText('Cargando este ajuste…')).toBeOnTheScreen();
      expect(screen.queryByTestId('inactivity-threshold-input')).toBeNull();
    });

    it('si no se puede leer, dice por qué y «Reintentar» lo vuelve a pedir', async () => {
      dashboard.readThreshold.mockRejectedValueOnce(new AppError('forbidden'));
      await openSettings();

      expect(await screen.findByText('No tienes permiso para hacer esto.')).toBeOnTheScreen();
      expect(screen.queryByText('Cargando este ajuste…')).toBeNull();
      await fireEvent.press(screen.getByTestId('inactivity-threshold-retry'));

      expect(await screen.findByTestId('inactivity-threshold-input')).toHaveDisplayValue('3');
      expect(dashboard.readThreshold).toHaveBeenCalledTimes(2);
      expect(screen.queryByText('No tienes permiso para hacer esto.')).toBeNull();
    });
  });

  describe('guardar', () => {
    it('un número distinto y válido activa el botón y se guarda con el id del profesional', async () => {
      await openSettings();
      await screen.findByTestId('inactivity-threshold-input');

      await type('7');
      expect(saveButton()).toBeEnabled();
      await fireEvent.press(saveButton());

      await waitFor(() => {
        expect(dashboard.saveThreshold).toHaveBeenCalledTimes(1);
      });
      expect(dashboard.saveThreshold).toHaveBeenCalledWith('pro-1', 7);
      expect(await screen.findByText(SAVED_TEXT)).toBeOnTheScreen();
      // Lo guardado pasa a ser lo que hay: el campo lo enseña y no queda nada por guardar.
      expect(input()).toHaveDisplayValue('7');
      await waitFor(() => {
        expect(saveButton()).toBeDisabled();
      });
    });

    it('mientras guarda, el botón va ocupado, el campo conserva lo escrito y no se envía dos veces', async () => {
      dashboard.saveThreshold.mockReturnValue(new Promise(() => undefined));
      await openSettings();
      await screen.findByTestId('inactivity-threshold-input');
      await type('12');

      await fireEvent.press(saveButton());
      await fireEvent.press(saveButton());

      await waitFor(() => {
        expect(saveButton()).toBeBusy();
      });
      expect(input()).toHaveDisplayValue('12');
      expect(screen.queryByText(SAVED_TEXT)).toBeNull();
      expect(dashboard.saveThreshold).toHaveBeenCalledTimes(1);
    });

    it('guarda lo que devuelve la base, no lo que se escribió', async () => {
      dashboard.saveThreshold.mockResolvedValue(9);
      await openSettings();
      await screen.findByTestId('inactivity-threshold-input');

      await type('7');
      await fireEvent.press(saveButton());

      expect(await screen.findByText(SAVED_TEXT)).toBeOnTheScreen();
      expect(input()).toHaveDisplayValue('9');
    });

    it('con espacios y ceros a la izquierda manda el número limpio', async () => {
      await openSettings();
      await screen.findByTestId('inactivity-threshold-input');

      await type(' 07 ');
      await fireEvent.press(saveButton());

      await waitFor(() => {
        expect(dashboard.saveThreshold).toHaveBeenCalledWith('pro-1', 7);
      });
    });

    it('los dos extremos, 1 y 30, se guardan', async () => {
      await openSettings();
      await screen.findByTestId('inactivity-threshold-input');

      await type('30');
      await fireEvent.press(saveButton());
      await screen.findByText(SAVED_TEXT);
      await type('1');
      await fireEvent.press(saveButton());

      await waitFor(() => {
        expect(dashboard.saveThreshold).toHaveBeenCalledTimes(2);
      });
      expect(dashboard.saveThreshold).toHaveBeenNthCalledWith(1, 'pro-1', 30);
      expect(dashboard.saveThreshold).toHaveBeenNthCalledWith(2, 'pro-1', 1);
    });

    it('«Hecho» en el teclado también guarda', async () => {
      await openSettings();
      await screen.findByTestId('inactivity-threshold-input');

      await type('10');
      await fireEvent(input(), 'submitEditing');

      await waitFor(() => {
        expect(dashboard.saveThreshold).toHaveBeenCalledWith('pro-1', 10);
      });
    });

    it('escribir otra vez quita el «Guardado»', async () => {
      await openSettings();
      await screen.findByTestId('inactivity-threshold-input');
      await type('7');
      await fireEvent.press(saveButton());
      await screen.findByText(SAVED_TEXT);

      await type('8');

      expect(screen.queryByText(SAVED_TEXT)).toBeNull();
    });

    it('el mismo número, escrito como sea, no se puede guardar', async () => {
      await openSettings();
      await screen.findByTestId('inactivity-threshold-input');

      for (const same of ['3', '03', ' 3 ']) {
        await type(same);
        expect(saveButton()).toBeDisabled();
      }
      await fireEvent(input(), 'submitEditing');

      expect(dashboard.saveThreshold).not.toHaveBeenCalled();
    });
  });

  describe('lo que no vale no se guarda y se explica', () => {
    it.each([
      ['', 'Escribe un número de días.'],
      ['   ', 'Escribe un número de días.'],
      ['abc', 'Escribe solo un número entero, sin decimales ni letras.'],
      ['3,5', 'Escribe solo un número entero, sin decimales ni letras.'],
      ['-2', 'Escribe solo un número entero, sin decimales ni letras.'],
      ['0', 'Tiene que estar entre 1 y 30 días.'],
      ['31', 'Tiene que estar entre 1 y 30 días.'],
      ['100', 'Tiene que estar entre 1 y 30 días.'],
    ])('«%s»', async (text, message) => {
      await openSettings();
      await screen.findByTestId('inactivity-threshold-input');

      await type(text);

      expect(await screen.findByText(message)).toBeOnTheScreen();
      expect(saveButton()).toBeDisabled();
      await fireEvent(input(), 'submitEditing');
      expect(dashboard.saveThreshold).not.toHaveBeenCalled();
    });

    it('al abrir, sin tocar nada, no hay ningún error', async () => {
      await openSettings();
      await screen.findByTestId('inactivity-threshold-input');

      expect(screen.queryByRole('alert')).toBeNull();
    });

    it('al corregirlo, el error se va', async () => {
      await openSettings();
      await screen.findByTestId('inactivity-threshold-input');
      await type('99');
      await screen.findByText('Tiene que estar entre 1 y 30 días.');

      await type('9');

      expect(screen.queryByText('Tiene que estar entre 1 y 30 días.')).toBeNull();
      expect(saveButton()).toBeEnabled();
    });
  });

  describe('si falla al guardar', () => {
    it('avisa con el texto del código y «Reintentar» repite el guardado con lo escrito', async () => {
      dashboard.saveThreshold.mockRejectedValueOnce(new AppError('network'));
      await openSettings();
      await screen.findByTestId('inactivity-threshold-input');
      await type('12');

      await fireEvent.press(saveButton());

      expect(
        await screen.findByText('No hay conexión. Comprueba tu red e inténtalo de nuevo.'),
      ).toBeOnTheScreen();
      // El campo conserva lo escrito y no dice «Guardado».
      expect(input()).toHaveDisplayValue('12');
      expect(screen.queryByText(SAVED_TEXT)).toBeNull();

      await fireEvent.press(
        within(screen.getByTestId('toast')).getByRole('button', { name: 'Reintentar' }),
      );

      expect(await screen.findByText(SAVED_TEXT)).toBeOnTheScreen();
      expect(dashboard.saveThreshold).toHaveBeenCalledTimes(2);
      expect(dashboard.saveThreshold).toHaveBeenLastCalledWith('pro-1', 12);
    });

    it('«Reintentar» manda el número que haya escrito en ese momento', async () => {
      dashboard.saveThreshold.mockRejectedValueOnce(new AppError('network'));
      await openSettings();
      await screen.findByTestId('inactivity-threshold-input');
      await type('12');
      await fireEvent.press(saveButton());
      await screen.findByText('No hay conexión. Comprueba tu red e inténtalo de nuevo.');

      await type('8');
      await fireEvent.press(
        within(screen.getByTestId('toast')).getByRole('button', { name: 'Reintentar' }),
      );

      expect(await screen.findByText(SAVED_TEXT)).toBeOnTheScreen();
      expect(dashboard.saveThreshold).toHaveBeenLastCalledWith('pro-1', 8);
      expect(input()).toHaveDisplayValue('8');
    });

    it('un fallo que no se arregla repitiendo avisa sin «Reintentar»', async () => {
      dashboard.saveThreshold.mockRejectedValue(new AppError('forbidden'));
      await openSettings();
      await screen.findByTestId('inactivity-threshold-input');
      await type('12');

      await fireEvent.press(saveButton());

      expect(await screen.findByText('No tienes permiso para hacer esto.')).toBeOnTheScreen();
      expect(
        within(screen.getByTestId('toast')).queryByRole('button', { name: 'Reintentar' }),
      ).toBeNull();
      expect(screen.queryByText(SAVED_TEXT)).toBeNull();
      expect(input()).toHaveDisplayValue('12');
    });
  });

  describe('cambia el criterio del Panel', () => {
    it('al guardar, el Panel vuelve a leer (el servidor aplica el umbral nuevo)', async () => {
      useSessionStore.getState().applySession(fakeAuthSession('pro-1'));
      onboarding.readState.mockResolvedValue({ completed: true, role: 'professional' });
      await renderApp('/professional');
      await waitFor(() => {
        expect(screen).toHavePathname('/professional');
      });
      await screen.findByText('Aquí verás cómo va cada cliente en cuanto tengas el primero.');
      expect(dashboard.read).toHaveBeenCalledTimes(1);
      await testRouter.navigate('/professional/settings');
      await screen.findByTestId('inactivity-threshold-input');

      await type('6');
      await fireEvent.press(saveButton());
      await screen.findByText(SAVED_TEXT);

      await waitFor(() => {
        expect(dashboard.read).toHaveBeenCalledTimes(2);
      });
    });

    it('si falla, el Panel no se vuelve a leer', async () => {
      dashboard.saveThreshold.mockRejectedValue(new AppError('forbidden'));
      useSessionStore.getState().applySession(fakeAuthSession('pro-1'));
      onboarding.readState.mockResolvedValue({ completed: true, role: 'professional' });
      await renderApp('/professional');
      await screen.findByText('Aquí verás cómo va cada cliente en cuanto tengas el primero.');
      await testRouter.navigate('/professional/settings');
      await screen.findByTestId('inactivity-threshold-input');

      await type('6');
      await fireEvent.press(saveButton());
      await screen.findByText('No tienes permiso para hacer esto.');

      expect(dashboard.read).toHaveBeenCalledTimes(1);
    });
  });
});
