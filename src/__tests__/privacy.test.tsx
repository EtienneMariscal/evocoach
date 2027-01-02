import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { testRouter } from 'expo-router/testing-library';
import { Alert } from 'react-native';

import '@/core/i18n';
import { AppError } from '@/core/errors';
import errorsTexts from '@/core/i18n/locales/es/errors.json';
import onboardingTexts from '@/core/i18n/locales/es/onboarding.json';
import privacyTexts from '@/core/i18n/locales/es/privacy.json';
import { formatLongDate } from '@/core/utils/format-date';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useRecoveryStore } from '@/features/auth/hooks/recovery-store';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';
import { useToastStore } from '@/features/feedback/hooks/toast-store';
import { linksRepository } from '@/features/links/data/links-repository';
import { onboardingRepository } from '@/features/onboarding/data/onboarding-repository';
import { photoConsentKey } from '@/features/photos/hooks/photos-keys';
import { consentsRepository } from '@/features/privacy/data/consents-repository';
import type { ConsentRecord } from '@/features/privacy/domain/consent-status';
import { todayRepository } from '@/features/today/data/today-repository';
import { routineRepository } from '@/features/workouts/data/routine-repository';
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

const onboarding = jest.mocked(onboardingRepository);
const links = jest.mocked(linksRepository);
const today = jest.mocked(todayRepository);
const routine = jest.mocked(routineRepository);
const consents = jest.mocked(consentsRepository);

const GIVEN = '2026-12-01T10:00:00Z';
const NOW = '2026-12-20T10:00:00Z';
const LINKED = {
  linkId: 'link-1',
  startedAt: GIVEN,
  fullName: 'Ana Pérez',
  businessName: null,
};
const given = (purpose: ConsentRecord['purpose'], granted = true): ConsentRecord => ({
  purpose,
  granted,
  at: GIVEN,
});
const ALL_GIVEN = [
  given('terms'),
  given('privacy_policy'),
  given('health_data'),
  given('progress_photos'),
];

/** La base: lo que se guarda es lo que se lee después. */
let stored: readonly ConsentRecord[];

type Role = 'professional' | 'client';

async function openZone(role: Role) {
  useSessionStore.getState().applySession(fakeAuthSession('u-1'));
  onboarding.readState.mockResolvedValue({ completed: true, role });
  const app = await renderApp(`/${role}`);
  await waitFor(() => {
    expect(screen).toHavePathname(`/${role}`);
  });
  return app;
}

async function openPrivacy(role: Role = 'client') {
  const app = await openZone(role);
  await testRouter.navigate(`/${role}/privacy`);
  await screen.findByText(privacyTexts.description[role]);
  return app;
}

const card = (purpose: string) => screen.getByTestId(`consent-${purpose}`);
const status = (purpose: string) => screen.getByTestId(`consent-status-${purpose}`);
const action = (purpose: string) => screen.getByTestId(`consent-action-${purpose}`);

type AlertButton = { text?: string; style?: string; onPress?: () => void };
let alertSpy: jest.SpyInstance;

async function answerAlert(text: string) {
  const buttons = alertSpy.mock.calls.at(-1)?.[2] as AlertButton[];
  const button = buttons.find((candidate) => candidate.text === text);
  await act(async () => {
    button?.onPress?.();
    await Promise.resolve();
  });
}

beforeEach(() => {
  mockNativeSettings();
  alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  stored = ALL_GIVEN;
  consents.current.mockReset().mockImplementation(() => Promise.resolve(stored));
  consents.record.mockReset().mockImplementation((purpose, granted) => {
    const saved = { purpose, granted, at: NOW };
    stored = [...stored.filter((record) => record.purpose !== purpose), saved];
    return Promise.resolve(saved);
  });
  today.activeDiet.mockReset().mockResolvedValue(null);
  routine.activeRoutine.mockReset().mockResolvedValue(null);
  links.myProfessional.mockReset().mockResolvedValue(LINKED);
  onboarding.readState.mockReset();
  useSessionStore.setState(LOADING_SESSION);
  useRecoveryStore.setState({ pending: false });
  useToastStore.setState({ toast: null });
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('privacidad (T9.2)', () => {
  describe('lo que se ve', () => {
    it.each(['client', 'professional'] as const)(
      'se entra desde los ajustes (%s)',
      async (role) => {
        await openZone(role);
        await testRouter.navigate(`/${role}/settings`);

        const { description, open } = privacyTexts.card[role];
        expect(await screen.findByText(description)).toBeOnTheScreen();
        await fireEvent.press(screen.getByRole('button', { name: open }));

        await waitFor(() => {
          expect(screen).toHavePathname(`/${role}/privacy`);
        });
        expect(await screen.findByTestId('consents-accepted')).toBeOnTheScreen();
      },
    );

    it('el cliente ve cada permiso por separado, con el texto que aceptó, lo que dijo y cuándo', async () => {
      stored = [given('terms'), given('health_data'), given('progress_photos', false)];
      await openPrivacy();
      await screen.findByTestId('consent-health_data');

      const items = onboardingTexts.consents.items;
      expect(within(card('health_data')).getByText(items.health_data.description)).toBeTruthy();
      expect(status('health_data')).toHaveTextContent(`Permiso dado el ${formatLongDate(GIVEN)}.`);
      expect(
        within(card('progress_photos')).getByText(items.progress_photos.description),
      ).toBeTruthy();
      expect(status('progress_photos')).toHaveTextContent(
        `Sin permiso desde el ${formatLongDate(GIVEN)}.`,
      );
      expect(consents.current).toHaveBeenCalledWith('u-1');
    });

    it('cada botón dice lo que hace: retirar lo dado, dar lo que no', async () => {
      stored = [given('health_data'), given('progress_photos', false)];
      await openPrivacy();
      await screen.findByTestId('consent-health_data');

      const { health_data, progress_photos } = privacyTexts.items;
      expect(screen.getByRole('button', { name: health_data.withdraw })).toBeOnTheScreen();
      expect(screen.getByRole('button', { name: progress_photos.grant })).toBeOnTheScreen();
    });

    it('un permiso que nunca se ha preguntado lo dice, y se puede dar', async () => {
      stored = [given('health_data')];
      await openPrivacy();
      await screen.findByTestId('consent-progress_photos');

      expect(status('progress_photos')).toHaveTextContent('Aún no has dado este permiso.');
      expect(
        screen.getByRole('button', { name: privacyTexts.items.progress_photos.grant }),
      ).toBeEnabled();
    });

    it('sin el permiso de las fotos dice qué significa (T9.3)', async () => {
      stored = [given('health_data', false), given('progress_photos', false)];
      await openPrivacy();

      const withheld = await screen.findByTestId('consent-photos-withheld');
      expect(withheld).toHaveTextContent(privacyTexts.items.progress_photos.withheld);
      expect(within(card('progress_photos')).getByTestId('consent-photos-withheld')).toBeTruthy();
      expect(screen.getAllByTestId('consent-photos-withheld')).toHaveLength(1);
    });

    it.each([
      ['dado', [given('progress_photos')]],
      ['sin responder', [given('health_data')]],
    ])('con el permiso %s no lo dice', async (_name, records) => {
      stored = records;
      await openPrivacy();
      await screen.findByTestId('consent-progress_photos');

      expect(screen.queryByTestId('consent-photos-withheld')).toBeNull();
    });

    it('los términos y la política salen como lo que aceptó, cada uno con su fecha y sin botón', async () => {
      stored = [given('terms'), { ...given('privacy_policy'), at: NOW }, given('health_data')];
      await openPrivacy();
      const accepted = await screen.findByTestId('consents-accepted');

      const { terms, privacyPolicy } = privacyTexts.accepted;
      const lines = within(accepted).getAllByText(
        /^(Términos de uso|Política de privacidad|Aceptado el .+)$/,
      );
      expect(lines.map((line) => line.children.join(''))).toEqual([
        terms,
        `Aceptado el ${formatLongDate(GIVEN)}`,
        privacyPolicy,
        `Aceptado el ${formatLongDate(NOW)}`,
      ]);
      expect(within(accepted).queryByRole('button')).toBeNull();
    });

    it('sin nada aceptado guardado, esa tarjeta no sale', async () => {
      stored = [given('health_data')];
      await openPrivacy();
      await screen.findByTestId('consent-health_data');

      expect(screen.queryByTestId('consents-accepted')).toBeNull();
    });

    it('el profesional no tiene permisos que cambiar: ve lo que aceptó y no se le habla de decidir', async () => {
      await openPrivacy('professional');
      const accepted = await screen.findByTestId('consents-accepted');

      expect(within(accepted).getByText(privacyTexts.accepted.terms)).toBeOnTheScreen();
      expect(within(accepted).getByText(privacyTexts.accepted.privacyPolicy)).toBeOnTheScreen();
      expect(screen.queryAllByTestId(/^consent-/)).toEqual([]);
      expect(screen.queryByText(privacyTexts.description.client)).toBeNull();
    });

    it('mientras se leen lo dice, y no enseña ninguno como «no dado»', async () => {
      consents.current.mockReturnValue(new Promise(() => undefined));
      await openPrivacy();

      expect(screen.getByText(privacyTexts.loading)).toBeOnTheScreen();
      expect(screen.queryByTestId('consent-health_data')).toBeNull();
    });

    it('si no se pueden leer enseña el texto del código y deja repetir', async () => {
      consents.current.mockRejectedValueOnce(new AppError('forbidden'));
      await openPrivacy();

      expect(await screen.findByText(errorsTexts.forbidden)).toBeOnTheScreen();
      await fireEvent.press(screen.getByRole('button', { name: privacyTexts.retry }));

      expect(await screen.findByTestId('consent-health_data')).toBeOnTheScreen();
    });
  });

  describe('dar y retirar', () => {
    it('retirar el de las fotos es un toque: sin preguntar y sin tocar nada más', async () => {
      await openPrivacy();
      await screen.findByTestId('consent-progress_photos');
      links.myProfessional.mockClear();

      await fireEvent.press(action('progress_photos'));

      await waitFor(() => {
        expect(status('progress_photos')).toHaveTextContent(
          `Sin permiso desde el ${formatLongDate(NOW)}.`,
        );
      });
      expect(alertSpy).not.toHaveBeenCalled();
      expect(consents.record.mock.calls).toEqual([['progress_photos', false, 'settings']]);
      expect(status('health_data')).toHaveTextContent(/^Permiso dado/);
      expect(links.myProfessional).not.toHaveBeenCalled();
      expect(
        screen.getByRole('button', { name: privacyTexts.items.progress_photos.grant }),
      ).toBeEnabled();
    });

    it('y volver a darlo, también', async () => {
      stored = [given('progress_photos', false)];
      await openPrivacy();

      await fireEvent.press(await screen.findByTestId('consent-action-progress_photos'));

      await waitFor(() => {
        expect(status('progress_photos')).toHaveTextContent(
          `Permiso dado el ${formatLongDate(NOW)}.`,
        );
      });
      expect(consents.record.mock.calls).toEqual([['progress_photos', true, 'settings']]);
    });

    it.each([
      ['retirar', true],
      ['dar', false],
    ])('%s las fotos se nota al momento en la pantalla de subirlas', async (_name, before) => {
      stored = [given('progress_photos', before)];
      const { queryClient } = await openPrivacy();
      queryClient.setQueryData(photoConsentKey('u-1'), before);

      await fireEvent.press(await screen.findByTestId('consent-action-progress_photos'));

      await waitFor(() => {
        expect(queryClient.getQueryData(photoConsentKey('u-1'))).toBe(!before);
      });
      expect(alertSpy).not.toHaveBeenCalled();
      expect(consents.record.mock.calls).toEqual([['progress_photos', !before, 'settings']]);
    });

    it('retirar otro permiso no cambia el de las fotos', async () => {
      const { queryClient } = await openPrivacy();
      queryClient.setQueryData(photoConsentKey('u-1'), true);

      await fireEvent.press(await screen.findByTestId('consent-action-health_data'));
      await answerAlert(privacyTexts.confirm.confirm);
      await waitFor(() => {
        expect(status('health_data')).toHaveTextContent(/^Sin permiso/);
      });

      expect(queryClient.getQueryData(photoConsentKey('u-1'))).toBe(true);
    });

    it('el cambio se ve aunque después no se pueda volver a leer', async () => {
      await openPrivacy();
      await screen.findByTestId('consent-progress_photos');
      consents.current.mockClear().mockRejectedValue(new AppError('forbidden'));

      await fireEvent.press(action('progress_photos'));

      await waitFor(() => {
        expect(status('progress_photos')).toHaveTextContent(
          `Sin permiso desde el ${formatLongDate(NOW)}.`,
        );
      });
      expect(consents.current).toHaveBeenCalled();
      expect(status('health_data')).toHaveTextContent(/^Permiso dado/);
    });

    it('una lectura que ya estaba en marcha no tapa el cambio', async () => {
      const { queryClient } = await openPrivacy();
      await screen.findByTestId('consent-progress_photos');
      let finishOldRead: (records: readonly ConsentRecord[]) => void = () => undefined;
      consents.current.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finishOldRead = resolve;
          }),
      );
      await act(async () => {
        void queryClient.invalidateQueries({ queryKey: ['privacy'] });
        await Promise.resolve();
      });

      await fireEvent.press(action('progress_photos'));
      await waitFor(() => {
        expect(status('progress_photos')).toHaveTextContent(/^Sin permiso/);
      });
      await act(async () => {
        finishOldRead(ALL_GIVEN);
        await Promise.resolve();
      });

      expect(status('progress_photos')).toHaveTextContent(/^Sin permiso/);
    });

    it('mientras se guarda, ningún botón manda otro cambio', async () => {
      consents.record.mockReturnValue(new Promise(() => undefined));
      // Dar el de salud no pregunta antes: así las dos pulsaciones mandarían algo
      stored = [given('health_data', false), given('progress_photos')];
      await openPrivacy();
      await screen.findByTestId('consent-progress_photos');

      // La segunda llega antes de que la pantalla se entere de que hay un envío (los temporizadores están parados)
      await fireEvent.press(action('progress_photos'));
      expect(action('health_data')).toBeEnabled();
      await fireEvent.press(action('health_data'));
      expect(consents.record.mock.calls).toEqual([['progress_photos', false, 'settings']]);

      await waitFor(() => {
        expect(action('progress_photos')).toBeBusy();
      });
      expect(action('health_data')).toBeDisabled();
      expect(action('health_data')).not.toBeBusy();
    });

    it('si falla lo dice, deja todo como estaba y «Reintentar» lo repite', async () => {
      consents.record.mockRejectedValueOnce(new AppError('network'));
      await openPrivacy();

      await fireEvent.press(await screen.findByTestId('consent-action-progress_photos'));

      expect(await screen.findByText(errorsTexts.network)).toBeOnTheScreen();
      expect(status('progress_photos')).toHaveTextContent(/^Permiso dado/);

      await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));

      await waitFor(() => {
        expect(status('progress_photos')).toHaveTextContent(/^Sin permiso/);
      });
      expect(consents.record.mock.calls).toEqual([
        ['progress_photos', false, 'settings'],
        ['progress_photos', false, 'settings'],
      ]);
    });
  });

  describe('retirar los datos de salud', () => {
    it('antes dice lo que va a pasar, y «Cancelar» no cambia nada', async () => {
      await openPrivacy();

      await fireEvent.press(await screen.findByTestId('consent-action-health_data'));

      const { title, message, cancel, confirm } = privacyTexts.confirm;
      expect(alertSpy).toHaveBeenCalledTimes(1);
      expect(alertSpy).toHaveBeenCalledWith(title, message, [
        expect.objectContaining({ text: cancel, style: 'cancel' }),
        expect.objectContaining({ text: confirm, style: 'destructive' }),
      ]);
      await answerAlert(cancel);
      expect(consents.record).not.toHaveBeenCalled();
      expect(status('health_data')).toHaveTextContent(/^Permiso dado/);
    });

    it('al confirmar deja de tener profesional al momento, aunque no se pueda volver a leer', async () => {
      const { queryClient } = await openPrivacy();
      expect(queryClient.getQueryData(['links', 'u-1', 'my-professional'])).toEqual(LINKED);
      links.myProfessional.mockReset().mockRejectedValue(new AppError('forbidden'));
      today.activeDiet.mockClear();

      await fireEvent.press(await screen.findByTestId('consent-action-health_data'));
      await answerAlert(privacyTexts.confirm.confirm);

      await waitFor(() => {
        expect(status('health_data')).toHaveTextContent(
          `Sin permiso desde el ${formatLongDate(NOW)}.`,
        );
      });
      expect(consents.record.mock.calls).toEqual([['health_data', false, 'settings']]);
      expect(queryClient.getQueryData(['links', 'u-1', 'my-professional'])).toBeNull();
      // «Hoy», que sigue debajo, vuelve a leer el plan (ya archivado) sin que nadie lo toque
      await waitFor(() => {
        expect(today.activeDiet).toHaveBeenCalled();
      });
    });

    it('volver a darlo es un toque y no inventa un profesional', async () => {
      stored = [given('health_data', false)];
      links.myProfessional.mockResolvedValue(null);
      const { queryClient } = await openPrivacy();

      await fireEvent.press(await screen.findByTestId('consent-action-health_data'));

      await waitFor(() => {
        expect(status('health_data')).toHaveTextContent(/^Permiso dado/);
      });
      expect(alertSpy).not.toHaveBeenCalled();
      expect(consents.record.mock.calls).toEqual([['health_data', true, 'settings']]);
      expect(queryClient.getQueryData(['links', 'u-1', 'my-professional'])).toBeNull();
    });

    it('si falla, el profesional sigue y el aviso lo dice aunque ya no esté en la pantalla', async () => {
      let fail: (error: unknown) => void = () => undefined;
      consents.record.mockReturnValueOnce(
        new Promise((_resolve, reject) => {
          fail = reject;
        }),
      );
      const { queryClient } = await openPrivacy();
      await fireEvent.press(await screen.findByTestId('consent-action-health_data'));
      await answerAlert(privacyTexts.confirm.confirm);
      await testRouter.back('/client');

      await act(async () => {
        fail(new AppError('server'));
        await Promise.resolve();
      });

      expect(await screen.findByText(errorsTexts.server)).toBeOnTheScreen();
      expect(queryClient.getQueryData(['links', 'u-1', 'my-professional'])).toEqual(LINKED);
    });
  });

  describe('con otra cuenta ya abierta en el mismo móvil', () => {
    const RETRY = 'Reintentar';
    const switchAccount = () =>
      act(async () => {
        useSessionStore.getState().applySession(fakeAuthSession('u-2'));
        await Promise.resolve();
      });

    it('el aviso con «Reintentar» de la cuenta anterior desaparece', async () => {
      consents.record.mockRejectedValueOnce(new AppError('network'));
      await openPrivacy();
      await fireEvent.press(await screen.findByTestId('consent-action-health_data'));
      await answerAlert(privacyTexts.confirm.confirm);
      await screen.findByRole('button', { name: RETRY });

      await switchAccount();

      await waitFor(() => {
        expect(screen.queryByRole('button', { name: RETRY })).toBeNull();
      });
      expect(consents.record).toHaveBeenCalledTimes(1);
    });

    it('si el fallo llega después del cambio, «Reintentar» no toca la cuenta nueva', async () => {
      let fail: (error: unknown) => void = () => undefined;
      consents.record.mockReturnValueOnce(
        new Promise((_resolve, reject) => {
          fail = reject;
        }),
      );
      await openPrivacy();
      await fireEvent.press(await screen.findByTestId('consent-action-health_data'));
      await answerAlert(privacyTexts.confirm.confirm);
      await switchAccount();
      await act(async () => {
        fail(new AppError('network'));
        await Promise.resolve();
      });

      await fireEvent.press(await screen.findByRole('button', { name: RETRY }));

      expect(await screen.findByText(errorsTexts.auth)).toBeOnTheScreen();
      expect(consents.record).toHaveBeenCalledTimes(1);
    });

    it('una confirmación que se quedó abierta tampoco', async () => {
      await openPrivacy();
      await fireEvent.press(await screen.findByTestId('consent-action-health_data'));
      await switchAccount();

      await answerAlert(privacyTexts.confirm.confirm);

      expect(await screen.findByText(errorsTexts.auth)).toBeOnTheScreen();
      expect(consents.record).not.toHaveBeenCalled();
    });
  });
});
