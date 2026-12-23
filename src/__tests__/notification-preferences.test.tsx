import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { testRouter } from 'expo-router/testing-library';

import '@/core/i18n';
import { AppError } from '@/core/errors';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useRecoveryStore } from '@/features/auth/hooks/recovery-store';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';
import { useToastStore } from '@/features/feedback/hooks/toast-store';
import { notificationPreferencesRepository } from '@/features/notifications/data/notification-preferences-repository';
import { onboardingRepository } from '@/features/onboarding/data/onboarding-repository';
import { renderApp } from '@/testing/render-app';
import { mockNativeSettings } from '@/ui/test-utils';

jest.mock('@/features/notifications/data/notification-preferences-repository', () => ({
  notificationPreferencesRepository: { read: jest.fn(), save: jest.fn() },
}));
jest.mock('@/features/onboarding/data/onboarding-repository', () => ({
  onboardingRepository: {
    readState: jest.fn(),
    previewInvitation: jest.fn(),
    completeOnboarding: jest.fn(),
    recordConsent: jest.fn(),
  },
}));

const repository = jest.mocked(notificationPreferencesRepository);
const onboarding = jest.mocked(onboardingRepository);

const NIGHT = { start: '22:00', end: '08:00' };
const SAVED = 'Preferencias guardadas.';

type Role = 'professional' | 'client';

async function openSettings(role: Role = 'client') {
  useSessionStore.getState().applySession(fakeAuthSession('u-1'));
  onboarding.readState.mockResolvedValue({ completed: true, role });
  await renderApp(`/${role}`);
  await waitFor(() => {
    expect(screen).toHavePathname(`/${role}`);
  });
  await testRouter.navigate(`/${role}/settings`);
  await screen.findByRole('header', { name: 'Qué avisos recibes' });
}

const checkbox = (name: string) => screen.getByRole('checkbox', { name });
const start = () => screen.getByTestId('notification-quiet-start');
const end = () => screen.getByTestId('notification-quiet-end');
const saveButton = () => screen.getByTestId('notification-preferences-save');

beforeEach(() => {
  mockNativeSettings();
  repository.read.mockReset().mockResolvedValue([]);
  repository.save.mockReset().mockImplementation((_userId, rows) => Promise.resolve(rows));
  onboarding.readState.mockReset();
  useSessionStore.setState(LOADING_SESSION);
  useRecoveryStore.setState({ pending: false });
  useToastStore.setState({ toast: null });
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('preferencias de aviso (T8.9)', () => {
  it('el cliente ve los suyos, todos activados y sin horas silenciosas si no ha guardado nada', async () => {
    await openSettings('client');
    await screen.findByTestId('notification-kind-plan_published');

    expect(repository.read).toHaveBeenCalledWith('u-1', ['plan_published', 'checkin_due']);
    expect(checkbox('Plan nuevo o actualizado')).toBeChecked();
    expect(checkbox('Check-in pendiente')).toBeChecked();
    expect(checkbox('Horas sin avisos')).not.toBeChecked();
    expect(screen.queryByTestId('notification-kind-client_inactive')).toBeNull();
    expect(screen.queryByTestId('notification-quiet-start')).toBeNull();
    expect(saveButton()).toBeDisabled();
  });

  it('el profesional ve el suyo', async () => {
    await openSettings('professional');
    await screen.findByTestId('notification-kind-client_inactive');

    expect(repository.read).toHaveBeenCalledWith('u-1', ['client_inactive']);
    expect(screen.queryByTestId('notification-kind-plan_published')).toBeNull();

    await fireEvent.press(screen.getByTestId('notification-kind-client_inactive'));
    await fireEvent.press(saveButton());

    await screen.findByText(SAVED);
    expect(repository.save).toHaveBeenCalledWith('u-1', [
      { kind: 'client_inactive', enabled: false, quiet: null },
    ]);
  });

  it('enseña lo guardado', async () => {
    repository.read.mockResolvedValue([
      { kind: 'plan_published', enabled: true, quiet: NIGHT },
      { kind: 'checkin_due', enabled: false, quiet: NIGHT },
    ]);
    await openSettings();
    await screen.findByTestId('notification-quiet-start');

    expect(checkbox('Plan nuevo o actualizado')).toBeChecked();
    expect(checkbox('Check-in pendiente')).not.toBeChecked();
    expect(checkbox('Horas sin avisos')).toBeChecked();
    expect(start()).toHaveDisplayValue('22:00');
    expect(end()).toHaveDisplayValue('08:00');
    expect(saveButton()).toBeDisabled();
  });

  it('apaga un tipo, pone horas silenciosas y lo guarda todo de una vez', async () => {
    await openSettings();
    await fireEvent.press(await screen.findByTestId('notification-kind-checkin_due'));
    await fireEvent.press(checkbox('Horas sin avisos'));
    // Propone una franja, y se puede escribir sin los dos puntos.
    expect(start()).toHaveDisplayValue('22:00');
    await fireEvent.changeText(start(), '2330');
    await fireEvent.changeText(end(), '7');
    await fireEvent.press(saveButton());

    await screen.findByText(SAVED);
    const quiet = { start: '23:30', end: '07:00' };
    expect(repository.save).toHaveBeenCalledTimes(1);
    expect(repository.save).toHaveBeenCalledWith('u-1', [
      { kind: 'plan_published', enabled: true, quiet },
      { kind: 'checkin_due', enabled: false, quiet },
    ]);
    // Se queda lo guardado, ya con su forma, y sin nada más que guardar.
    expect(start()).toHaveDisplayValue('23:30');
    expect(end()).toHaveDisplayValue('07:00');
    expect(checkbox('Check-in pendiente')).not.toBeChecked();
    await waitFor(() => {
      expect(saveButton()).toBeDisabled();
    });
    // El mensaje se va con el siguiente cambio.
    await fireEvent.press(checkbox('Check-in pendiente'));
    expect(screen.queryByText(SAVED)).toBeNull();
    expect(saveButton()).toBeEnabled();
  });

  it('quitar la franja guarda sin horas', async () => {
    repository.read.mockResolvedValue([{ kind: 'plan_published', enabled: true, quiet: NIGHT }]);
    await openSettings();
    await fireEvent.press(await screen.findByTestId('notification-quiet'));
    expect(screen.queryByTestId('notification-quiet-start')).toBeNull();
    await fireEvent.press(saveButton());

    await screen.findByText(SAVED);
    expect(repository.save).toHaveBeenCalledWith('u-1', [
      { kind: 'plan_published', enabled: true, quiet: null },
      { kind: 'checkin_due', enabled: true, quiet: null },
    ]);
  });

  it.each([
    ['notification-quiet-start', '', 'Escribe una hora.'],
    ['notification-quiet-end', '25:00', 'Escribe una hora válida, por ejemplo 22:00.'],
    ['notification-quiet-end', '22:00', 'Tiene que ser distinta de la hora de inicio.'],
  ])('en %s, «%s» no se puede guardar', async (field, text, message) => {
    await openSettings();
    await fireEvent.press(await screen.findByTestId('notification-quiet'));
    await fireEvent.changeText(screen.getByTestId(field), text);

    expect(screen.getByText(message)).toBeOnTheScreen();
    expect(saveButton()).toBeDisabled();
    await fireEvent.press(saveButton());
    expect(repository.save).not.toHaveBeenCalled();
  });

  it('si falla al guardar avisa, conserva lo elegido y «Reintentar» manda lo que se ve entonces', async () => {
    repository.save.mockRejectedValueOnce(new AppError('network'));
    await openSettings();
    await fireEvent.press(await screen.findByTestId('notification-kind-checkin_due'));
    await fireEvent.press(saveButton());

    const retry = await screen.findByRole('button', { name: 'Reintentar' });
    expect(checkbox('Check-in pendiente')).not.toBeChecked();
    expect(screen.queryByText(SAVED)).toBeNull();
    await fireEvent.press(checkbox('Plan nuevo o actualizado'));
    await fireEvent.press(retry);

    await screen.findByText(SAVED);
    expect(repository.save).toHaveBeenLastCalledWith('u-1', [
      { kind: 'plan_published', enabled: false, quiet: null },
      { kind: 'checkin_due', enabled: false, quiet: null },
    ]);
  });

  it('dos pulsaciones seguidas guardan una vez, y mientras guarda no se puede cambiar', async () => {
    let finish: () => void = () => undefined;
    repository.save.mockImplementation(
      (_userId, rows) =>
        new Promise((resolve) => {
          finish = () => {
            resolve(rows);
          };
        }),
    );
    await openSettings();
    await fireEvent.press(await screen.findByTestId('notification-quiet'));
    // Las dos en el mismo instante: la segunda llega antes de que el botón se dibuje como ocupado.
    const press = saveButton().props.onClick as (event: object) => void;
    await act(async () => {
      press({ stopPropagation: jest.fn() });
      press({ stopPropagation: jest.fn() });
      await Promise.resolve();
    });

    await waitFor(() => {
      expect(checkbox('Check-in pendiente')).toBeDisabled();
    });
    expect(checkbox('Horas sin avisos')).toBeDisabled();
    expect(start()).toBeDisabled();
    expect(end()).toBeDisabled();
    expect(repository.save).toHaveBeenCalledTimes(1);
    finish();
    await screen.findByText(SAVED);
    expect(checkbox('Check-in pendiente')).toBeEnabled();
  });

  it('si no se pueden leer lo dice y deja reintentar', async () => {
    repository.read.mockRejectedValueOnce(new AppError('forbidden'));
    await openSettings();
    await fireEvent.press(await screen.findByTestId('notification-preferences-retry'));

    await screen.findByTestId('notification-kind-plan_published');
    expect(screen.queryByTestId('notification-preferences-retry')).toBeNull();
  });
});
