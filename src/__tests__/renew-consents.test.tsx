import { onlineManager } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import { Alert } from 'react-native';

import '@/core/i18n';
import { AppError } from '@/core/errors';
import onboardingTexts from '@/core/i18n/locales/es/onboarding.json';
import privacyTexts from '@/core/i18n/locales/es/privacy.json';
import { clearDeviceReminders } from '@/core/notifications/reminder-device';
import { startAppSyncSession } from '@/core/offline/runtime';
import { authRepository } from '@/features/auth/data/auth-repository';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';
import { useToastStore } from '@/features/feedback/hooks/toast-store';
import { linksRepository } from '@/features/links/data/links-repository';
import { onboardingRepository } from '@/features/onboarding/data/onboarding-repository';
import { CONSENT_VERSIONS, type ConsentPurpose } from '@/features/onboarding/domain/consents';
import type { ConsentAnswer, OnboardingState, Role } from '@/features/onboarding/domain/onboarding';
import { accountDeletionRepository } from '@/features/privacy/data/account-deletion-repository';
import { consentsRepository } from '@/features/privacy/data/consents-repository';
import { useRenewalStore } from '@/features/privacy/hooks/use-renewal-due';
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
const consents = jest.mocked(consentsRepository);
const deletion = jest.mocked(accountDeletionRepository);
const auth = jest.mocked(authRepository);

const texts = privacyTexts.renewal;
const items = onboardingTexts.consents.items;
const RENEWAL = '/renewal';
const ALL: ConsentPurpose[] = ['terms', 'privacy_policy', 'health_data', 'progress_photos'];

/** La base: lo que se contesta es lo que se lee después. */
let stored: OnboardingState;

function signIn(role: Role, accepted: readonly ConsentPurpose[] = ALL) {
  useSessionStore.getState().applySession(fakeAuthSession('u-1'));
  stored = {
    completed: true,
    role,
    deletesAt: null,
    consents: accepted.map((purpose) => ({ purpose, granted: true, version: '0.1' })),
  };
}

function publish(...purposes: ConsentPurpose[]) {
  for (const purpose of purposes) {
    jest.replaceProperty(CONSENT_VERSIONS, purpose, '1.0');
  }
}

async function openApp(path: string) {
  const app = await renderApp('/');
  await waitFor(() => {
    expect(screen).toHavePathname(path);
  });
  return app;
}

const tick = (purpose: ConsentPurpose) => fireEvent.press(screen.getByTestId(`consent-${purpose}`));
const submit = () => fireEvent.press(screen.getByTestId('renewal-submit'));
const canSubmit = () =>
  screen.getByTestId('renewal-submit').props.accessibilityState.disabled !== true;
const sent = () => consents.record.mock.calls;
const arrivesAt = (path: string) =>
  waitFor(() => {
    expect(screen).toHavePathname(path);
  });

type AlertButton = { text?: string; onPress?: () => void };
let alertSpy: jest.SpyInstance;

async function answerAlert(text: string) {
  const buttons = alertSpy.mock.calls.at(-1)?.[2] as AlertButton[];
  await act(async () => {
    buttons.find((button) => button.text === text)?.onPress?.();
    await Promise.resolve();
  });
}

beforeEach(() => {
  mockNativeSettings();
  alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  onboarding.readState.mockReset().mockImplementation(() => Promise.resolve(stored));
  consents.current.mockReset().mockResolvedValue([]);
  consents.record.mockReset().mockImplementation((purpose, granted) => {
    const answer: ConsentAnswer = { purpose, granted, version: CONSENT_VERSIONS[purpose] };
    stored = {
      ...stored,
      consents: [...(stored.consents ?? []).filter((old) => old.purpose !== purpose), answer],
    };
    return Promise.resolve({ purpose, granted, at: '2027-02-01T10:00:00Z' });
  });
  deletion.request.mockReset().mockImplementation(() => {
    stored = { ...stored, deletesAt: '2027-02-15T10:00:00Z' };
    return Promise.resolve('2027-02-15T10:00:00Z');
  });
  auth.signOut.mockReset().mockResolvedValue({ ok: true });
  jest.mocked(linksRepository).myProfessional.mockReset().mockResolvedValue(null);
  jest.mocked(todayRepository).activeDiet.mockReset().mockResolvedValue(null);
  jest.mocked(routineRepository).activeRoutine.mockReset().mockResolvedValue(null);
  jest.mocked(clearDeviceReminders).mockClear();
  jest.mocked(startAppSyncSession).mockClear();
  useSessionStore.setState(LOADING_SESSION);
  useToastStore.setState({ toast: null });
  useRenewalStore.setState({ postponedBy: null });
});

afterEach(async () => {
  await act(async () => {
    onlineManager.setOnline(true);
    await Promise.resolve();
  });
  jest.restoreAllMocks();
});

describe('volver a pedir lo aceptado cuando cambia (ADR 0114)', () => {
  it.each(['client', 'professional'] as const)(
    'sin cambios, se entra como siempre (%s)',
    async (role) => {
      signIn(role);

      await openApp(`/${role}`);
    },
  );

  it.each(['client', 'professional'] as const)(
    'con términos y política nuevos hay que aceptar los dos para seguir (%s)',
    async (role) => {
      publish('terms', 'privacy_policy');
      signIn(role);
      await openApp(RENEWAL);

      expect(screen.getByRole('header', { name: texts.title })).toBeOnTheScreen();
      expect(screen.getAllByRole('checkbox')).toHaveLength(2);
      expect(screen.getByTestId('legal-terms')).toBeOnTheScreen();
      expect(screen.getByTestId('legal-privacy')).toBeOnTheScreen();
      expect(screen.queryByText(texts.permissions)).toBeNull();
      expect(screen.queryByTestId('renewal-postpone')).toBeNull();
      expect(canSubmit()).toBe(false);

      await tick('terms');
      expect(canSubmit()).toBe(false);
      await tick('privacy_policy');
      await submit();

      await arrivesAt(`/${role}`);
      expect(sent()).toEqual([
        ['terms', true, 'app'],
        ['privacy_policy', true, 'app'],
      ]);
      expect(alertSpy).not.toHaveBeenCalled();
    },
  );

  it('ni un enlace ni la navegación se saltan la pantalla', async () => {
    publish('terms');
    signIn('client');
    await openApp(RENEWAL);

    // El router avisa por consola de que la guarda le ha cerrado el paso: es lo que se busca.
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    await act(async () => {
      router.navigate('/client/privacy');
      await Promise.resolve();
    });

    await arrivesAt(RENEWAL);
  });

  it('mientras contesta, el cliente sigue sincronizando y conserva sus recordatorios', async () => {
    publish('terms');
    signIn('client');
    await openApp(RENEWAL);

    await waitFor(() => {
      expect(startAppSyncSession).toHaveBeenCalled();
    });
    expect(clearDeviceReminders).not.toHaveBeenCalled();
  });

  describe('los permisos', () => {
    it('salen sin marcar; darlos otra vez basta para seguir', async () => {
      publish('health_data', 'progress_photos');
      signIn('client');
      await openApp(RENEWAL);

      expect(screen.getByText(texts.permissionsHint)).toBeOnTheScreen();
      for (const name of [items.health_data.title, items.progress_photos.title]) {
        expect(screen.getByRole('checkbox', { name })).not.toBeChecked();
      }
      await tick('health_data');
      await tick('progress_photos');
      await submit();

      await arrivesAt('/client');
      expect(sent()).toEqual([
        ['progress_photos', true, 'app'],
        ['health_data', true, 'app'],
      ]);
      expect(alertSpy).not.toHaveBeenCalled();
    });

    it('dejar sin marcar los datos de salud los retira, pero avisa antes de lo que pasa', async () => {
      publish('terms', 'health_data', 'progress_photos');
      signIn('client');
      await openApp(RENEWAL);
      await tick('terms');
      await submit();

      expect(alertSpy).toHaveBeenCalledWith(
        privacyTexts.confirm.title,
        privacyTexts.confirm.message,
        expect.anything(),
      );
      await answerAlert(privacyTexts.confirm.cancel);
      expect(sent()).toEqual([]);

      await submit();
      await answerAlert(privacyTexts.confirm.confirm);

      await arrivesAt('/client');
      // Lo que termina el vínculo va lo último: si falla algo antes, no ha pasado nada que no se pueda deshacer.
      expect(sent()).toEqual([
        ['terms', true, 'app'],
        ['progress_photos', false, 'app'],
        ['health_data', false, 'app'],
      ]);
    });
  });

  describe('si no se puede guardar', () => {
    it('sin red se puede seguir, y se pregunta otra vez al volver a abrir la app', async () => {
      publish('terms');
      signIn('client');
      const app = await openApp(RENEWAL);
      await act(async () => {
        onlineManager.setOnline(false);
        await Promise.resolve();
      });

      await fireEvent.press(await screen.findByTestId('renewal-postpone'));
      await arrivesAt('/client');
      expect(sent()).toEqual([]);

      await app.unmount();
      useRenewalStore.setState({ postponedBy: null });
      onlineManager.setOnline(true);
      await openApp(RENEWAL);
    });

    it('un fallo lo dice, conserva lo marcado y deja repetir o seguir', async () => {
      publish('terms', 'privacy_policy');
      signIn('professional');
      await openApp(RENEWAL);
      await tick('terms');
      await tick('privacy_policy');
      consents.record.mockRejectedValueOnce(new AppError('server'));
      await submit();

      await waitFor(() => {
        expect(useToastStore.getState().toast).toMatchObject({ messageKey: 'errors:server' });
      });
      expect(screen).toHavePathname(RENEWAL);
      expect(await screen.findByTestId('renewal-postpone')).toBeOnTheScreen();
      expect(canSubmit()).toBe(true);

      await act(async () => {
        useToastStore.getState().toast?.onRetry?.();
        await Promise.resolve();
      });
      await arrivesAt('/professional');
    });

    it('seguir sin contestar vale solo para esa cuenta', async () => {
      publish('terms');
      useRenewalStore.setState({ postponedBy: 'u-2' });
      signIn('client');

      await openApp(RENEWAL);
    });

    it('con otra cuenta ya abierta no se guarda nada en su nombre', async () => {
      publish('terms', 'privacy_policy');
      signIn('professional');
      await openApp(RENEWAL);
      await tick('terms');
      await tick('privacy_policy');
      consents.record.mockImplementationOnce((purpose, granted) => {
        useSessionStore.getState().applySession(fakeAuthSession('u-2'));
        return Promise.resolve({ purpose, granted, at: '2027-02-01T10:00:00Z' });
      });
      await submit();

      await waitFor(() => {
        expect(useToastStore.getState().toast).not.toBeNull();
      });
      expect(sent()).toHaveLength(1);
    });
  });

  describe('quien no está de acuerdo', () => {
    it('puede llevarse sus datos y borrar la cuenta', async () => {
      publish('terms');
      signIn('client');
      await openApp(RENEWAL);
      expect(screen.getByText(privacyTexts.export.prepare)).toBeOnTheScreen();

      await fireEvent.press(screen.getByTestId('delete-account-open'));
      await arrivesAt('/renewal/delete-account');
      await fireEvent.press(await screen.findByTestId('delete-account-understood'));
      await fireEvent.press(screen.getByTestId('delete-account-request'));
      await answerAlert(privacyTexts.deletion.confirm.confirm);

      await arrivesAt('/account-deletion');
      expect(sent()).toEqual([]);
    });

    it('puede cerrar la sesión', async () => {
      publish('terms');
      signIn('professional');
      await openApp(RENEWAL);

      await fireEvent.press(screen.getByTestId('renewal-sign-out'));

      await waitFor(() => {
        expect(auth.signOut).toHaveBeenCalledTimes(1);
      });
    });
  });
});
