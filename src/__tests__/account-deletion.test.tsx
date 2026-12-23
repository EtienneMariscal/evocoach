import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import { testRouter } from 'expo-router/testing-library';
import { Alert } from 'react-native';

import '@/core/i18n';
import { AppError } from '@/core/errors';
import errorsTexts from '@/core/i18n/locales/es/errors.json';
import privacyTexts from '@/core/i18n/locales/es/privacy.json';
import { getLogContext, resetLogContext } from '@/core/logging';
import { clearDeviceReminders } from '@/core/notifications/reminder-device';
import { startAppSyncSession } from '@/core/offline/runtime';
import { formatLongDate } from '@/core/utils/format-date';
import { authRepository } from '@/features/auth/data/auth-repository';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useRecoveryStore } from '@/features/auth/hooks/recovery-store';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';
import { useToastStore } from '@/features/feedback/hooks/toast-store';
import { linksRepository } from '@/features/links/data/links-repository';
import { onboardingRepository } from '@/features/onboarding/data/onboarding-repository';
import type { OnboardingState } from '@/features/onboarding/domain/onboarding';
import { accountDeletionRepository } from '@/features/privacy/data/account-deletion-repository';
import { consentsRepository } from '@/features/privacy/data/consents-repository';
import { todayRepository } from '@/features/today/data/today-repository';
import { routineRepository } from '@/features/workouts/data/routine-repository';
import { renderApp } from '@/testing/render-app';
import { mockNativeSettings } from '@/ui/test-utils';

jest.mock('@/core/notifications/reminder-device', () => ({
  clearDeviceReminders: jest.fn(() => Promise.resolve()),
  replaceDeviceReminders: jest.fn(() => Promise.resolve()),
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
jest.mock('@/features/links/data/links-repository', () => ({
  linksRepository: { myProfessional: jest.fn(), redeem: jest.fn(), endLink: jest.fn() },
}));
jest.mock('@/features/today/data/today-repository', () => ({
  todayRepository: { activeDiet: jest.fn() },
}));
jest.mock('@/features/workouts/data/routine-repository', () => ({
  routineRepository: { activeRoutine: jest.fn() },
}));
jest.mock('@/features/privacy/data/consents-repository', () => ({
  consentsRepository: { current: jest.fn(), record: jest.fn() },
}));
jest.mock('@/features/privacy/data/account-deletion-repository', () => ({
  accountDeletionRepository: { request: jest.fn(), cancel: jest.fn() },
}));

const onboarding = jest.mocked(onboardingRepository);
const auth = jest.mocked(authRepository);
const links = jest.mocked(linksRepository);
const today = jest.mocked(todayRepository);
const routine = jest.mocked(routineRepository);
const consents = jest.mocked(consentsRepository);
const deletion = jest.mocked(accountDeletionRepository);
const clearReminders = jest.mocked(clearDeviceReminders);
const startSync = jest.mocked(startAppSyncSession);

const DELETES_AT = '2027-01-06T10:00:00Z';
const LEAVING = '/account-deletion';
const { deletion: texts, leaving } = privacyTexts;
const LEAVING_TITLE = leaving.title.replace('{{date}}', formatLongDate(DELETES_AT));

type Role = 'professional' | 'client';
const ROLES: Role[] = ['client', 'professional'];

/** La base: lo que se pide o se cancela es lo que se lee después. */
let stored: OnboardingState;

function signIn(role: Role | null, deletesAt: string | null = null) {
  useSessionStore.getState().applySession(fakeAuthSession('u-1'));
  stored = { completed: role !== null, role, deletesAt };
}

async function openApp(url: string, path = url) {
  const app = await renderApp(url);
  await waitFor(() => {
    expect(screen).toHavePathname(path);
  });
  return app;
}

/** Abre la zona del rol y, desde ella, la pantalla para borrar la cuenta. */
async function openDelete(role: Role) {
  signIn(role);
  const app = await openApp(`/${role}`);
  await testRouter.navigate(`/${role}/delete-account`);
  await screen.findByTestId('delete-account-request');
  return app;
}

type AlertButton = { text?: string; style?: string; onPress?: () => void };
let alertSpy: jest.SpyInstance;

async function answerAlert(text: string) {
  const buttons = alertSpy.mock.calls.at(-1)?.[2] as AlertButton[];
  await act(async () => {
    buttons.find((button) => button.text === text)?.onPress?.();
    await Promise.resolve();
  });
}

async function requestDeletion() {
  await fireEvent.press(screen.getByTestId('delete-account-understood'));
  await fireEvent.press(screen.getByTestId('delete-account-request'));
  await answerAlert(texts.confirm.confirm);
}

beforeEach(() => {
  mockNativeSettings();
  alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  onboarding.readState.mockReset().mockImplementation(() => Promise.resolve(stored));
  deletion.request.mockReset().mockImplementation(() => {
    stored = { ...stored, deletesAt: DELETES_AT };
    return Promise.resolve(DELETES_AT);
  });
  deletion.cancel.mockReset().mockImplementation(() => {
    stored = { ...stored, deletesAt: null };
    return Promise.resolve();
  });
  auth.signOut.mockReset().mockResolvedValue({ ok: true });
  links.myProfessional.mockReset().mockResolvedValue(null);
  today.activeDiet.mockReset().mockResolvedValue(null);
  routine.activeRoutine.mockReset().mockResolvedValue(null);
  consents.current.mockReset().mockResolvedValue([]);
  clearReminders.mockClear();
  startSync.mockClear();
  useSessionStore.setState(LOADING_SESSION);
  useRecoveryStore.setState({ pending: false });
  useToastStore.setState({ toast: null });
  resetLogContext();
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('pedir el borrado de la cuenta (T9.4)', () => {
  it.each(ROLES)('se entra desde la privacidad (%s)', async (role) => {
    signIn(role);
    await openApp(`/${role}`);
    await testRouter.navigate(`/${role}/privacy`);

    await fireEvent.press(await screen.findByTestId('delete-account-open'));

    await waitFor(() => {
      expect(screen).toHavePathname(`/${role}/delete-account`);
    });
  });

  it('la entrada está aunque los permisos no se puedan leer', async () => {
    consents.current.mockRejectedValue(new AppError('forbidden'));
    signIn('client');
    await openApp('/client');
    await testRouter.navigate('/client/privacy');
    await screen.findByText(errorsTexts.forbidden);

    expect(screen.getByTestId('delete-account-open')).toBeOnTheScreen();
  });

  it.each(ROLES)('dice qué pasa ya y qué pasa a los 14 días a quien es (%s)', async (role) => {
    await openDelete(role);
    const other = role === 'client' ? 'professional' : 'client';

    expect(screen.getByText(texts.now[role])).toBeOnTheScreen();
    expect(screen.getByText(texts.later[role])).toBeOnTheScreen();
    expect(screen.queryByText(texts.now[other])).toBeNull();
    expect(screen.queryByText(texts.later[other])).toBeNull();
  });

  it('hay que confirmarlo dos veces: la casilla, y el aviso del sistema', async () => {
    await openDelete('client');
    const button = screen.getByTestId('delete-account-request');

    expect(button).toBeDisabled();
    await fireEvent.press(button);
    expect(alertSpy).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByTestId('delete-account-understood'));
    expect(button).toBeEnabled();
    await fireEvent.press(button);

    const { title, message, cancel, confirm } = texts.confirm;
    expect(alertSpy).toHaveBeenCalledWith(title, message, [
      expect.objectContaining({ text: cancel, style: 'cancel' }),
      expect.objectContaining({ text: confirm, style: 'destructive' }),
    ]);
    await answerAlert(cancel);
    expect(deletion.request).not.toHaveBeenCalled();
    expect(screen).toHavePathname('/client/delete-account');
  });

  it.each(ROLES)('al pedirlo se cierra su zona y se dice cuándo será (%s)', async (role) => {
    await openDelete(role);
    // Sin esperar a otra lectura: aunque después no se pueda leer el perfil
    onboarding.readState.mockRejectedValue(new AppError('forbidden'));

    await requestDeletion();

    await waitFor(() => {
      expect(screen).toHavePathname(LEAVING);
    });
    expect(screen.getByRole('header', { name: LEAVING_TITLE })).toBeOnTheScreen();
    expect(deletion.request).toHaveBeenCalledTimes(1);
  });

  it('una lectura del perfil que ya estaba en marcha no lo tapa', async () => {
    const { queryClient } = await openDelete('client');
    let finishOldRead: (state: OnboardingState) => void = () => undefined;
    onboarding.readState.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishOldRead = resolve;
        }),
    );
    await act(async () => {
      void queryClient.invalidateQueries({ queryKey: ['onboarding'] });
      await Promise.resolve();
    });

    await requestDeletion();
    await waitFor(() => {
      expect(screen).toHavePathname(LEAVING);
    });
    await act(async () => {
      finishOldRead({ completed: true, role: 'client', deletesAt: null });
      await jest.advanceTimersByTimeAsync(100);
    });

    expect(screen).toHavePathname(LEAVING);
  });

  it('si falla lo dice, no cambia nada y «Reintentar» lo repite', async () => {
    deletion.request.mockRejectedValueOnce(new AppError('network'));
    await openDelete('client');

    await requestDeletion();

    expect(await screen.findByText(errorsTexts.network)).toBeOnTheScreen();
    expect(screen).toHavePathname('/client/delete-account');

    await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));
    await waitFor(() => {
      expect(screen).toHavePathname(LEAVING);
    });
    expect(deletion.request).toHaveBeenCalledTimes(2);
  });

  it('mientras se envía no se manda otro', async () => {
    deletion.request.mockReturnValue(new Promise(() => undefined));
    await openDelete('client');

    await requestDeletion();
    await answerAlert(texts.confirm.confirm);

    expect(deletion.request).toHaveBeenCalledTimes(1);
    await waitFor(() => {
      expect(screen.getByTestId('delete-account-request')).toBeBusy();
    });
    expect(screen.getByTestId('delete-account-understood')).toBeDisabled();
  });

  it('confirmarlo con otra cuenta ya abierta no borra la de ahora', async () => {
    await openDelete('client');
    await fireEvent.press(screen.getByTestId('delete-account-understood'));
    await fireEvent.press(screen.getByTestId('delete-account-request'));

    await act(async () => {
      useSessionStore.getState().applySession(fakeAuthSession('u-2'));
      await Promise.resolve();
    });
    await answerAlert(texts.confirm.confirm);

    await waitFor(() => {
      expect(useToastStore.getState().toast).not.toBeNull();
    });
    expect(deletion.request).not.toHaveBeenCalled();
  });
});

describe('la cuenta en pausa (T9.4)', () => {
  it.each<[string, Role | null]>([
    ['un cliente', 'client'],
    ['un profesional', 'professional'],
    ['quien no terminó el alta', null],
  ])('%s abre la app y solo llega a esa pantalla', async (_name, role) => {
    signIn(role, DELETES_AT);

    await openApp('/', LEAVING);

    expect(await screen.findByRole('header', { name: LEAVING_TITLE })).toBeOnTheScreen();
    for (const url of ['/client', '/professional', '/role', '/login'] as const) {
      await act(async () => {
        router.navigate(url);
      });
      await waitFor(() => {
        expect(screen).toHavePathname(LEAVING);
      });
    }
  });

  it('quien no lo ha pedido no puede abrirla', async () => {
    signIn('client');

    await openApp(LEAVING, '/client');

    expect(screen.queryByTestId('account-leaving')).toBeNull();
  });

  it('quita los recordatorios del móvil y la etiqueta del rol de los registros', async () => {
    signIn('client', DELETES_AT);

    await openApp('/', LEAVING);

    expect(clearReminders).toHaveBeenCalled();
    expect(getLogContext()).toEqual({ role: null });
  });

  it('lo que el cliente registró antes sigue saliendo; el profesional no tiene nada que enviar', async () => {
    signIn('client', DELETES_AT);
    const { unmount } = await openApp('/', LEAVING);
    expect(startSync).toHaveBeenCalledWith('u-1');
    await unmount();

    startSync.mockClear();
    signIn('professional', DELETES_AT);
    await openApp('/', LEAVING);
    expect(startSync).not.toHaveBeenCalled();
  });

  it.each(ROLES)('cancelarlo devuelve a su zona, con todo vuelto a leer (%s)', async (role) => {
    signIn(role, DELETES_AT);
    const { queryClient } = await openApp('/', LEAVING);
    queryClient.setQueryData(['clients', 'u-1', 'list'], []);

    await fireEvent.press(screen.getByTestId('account-leaving-cancel'));

    await waitFor(() => {
      expect(screen).toHavePathname(`/${role}`);
    });
    expect(deletion.cancel).toHaveBeenCalledTimes(1);
    expect(queryClient.getQueryState(['clients', 'u-1', 'list'])?.isInvalidated).toBe(true);
  });

  it('si ya ha empezado, lo dice sin ofrecer repetirlo y se queda donde estaba', async () => {
    deletion.cancel.mockRejectedValue(new AppError('deletion_started'));
    signIn('client', DELETES_AT);
    await openApp('/', LEAVING);

    await fireEvent.press(screen.getByTestId('account-leaving-cancel'));

    expect(await screen.findByText(errorsTexts.deletion_started)).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Reintentar' })).toBeNull();
    expect(screen).toHavePathname(LEAVING);
  });

  it('sin red deja repetirlo', async () => {
    deletion.cancel.mockRejectedValueOnce(new AppError('network'));
    signIn('client', DELETES_AT);
    await openApp('/', LEAVING);

    await fireEvent.press(screen.getByTestId('account-leaving-cancel'));
    await fireEvent.press(await screen.findByRole('button', { name: 'Reintentar' }));

    await waitFor(() => {
      expect(screen).toHavePathname('/client');
    });
    expect(deletion.cancel).toHaveBeenCalledTimes(2);
  });

  it('mientras se cancela no se manda otra vez ni se cierra la sesión', async () => {
    deletion.cancel.mockReturnValue(new Promise(() => undefined));
    signIn('client', DELETES_AT);
    await openApp('/', LEAVING);
    const cancel = screen.getByTestId('account-leaving-cancel');
    const press = cancel.props.onClick as (event: object) => void;

    await act(async () => {
      press({ stopPropagation: jest.fn() });
      press({ stopPropagation: jest.fn() });
      await Promise.resolve();
    });

    expect(deletion.cancel).toHaveBeenCalledTimes(1);
    await waitFor(() => {
      expect(screen.getByTestId('account-leaving-cancel')).toBeBusy();
    });
    expect(screen.getByTestId('account-leaving-sign-out')).toBeDisabled();
  });

  it('se puede cerrar la sesión sin cancelarlo', async () => {
    signIn('professional', DELETES_AT);
    await openApp('/', LEAVING);

    await fireEvent.press(screen.getByTestId('account-leaving-sign-out'));

    await waitFor(() => {
      expect(auth.signOut).toHaveBeenCalledTimes(1);
    });
    expect(deletion.cancel).not.toHaveBeenCalled();
  });
});
