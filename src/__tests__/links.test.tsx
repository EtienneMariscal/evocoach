import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { testRouter } from 'expo-router/testing-library';
import { Alert } from 'react-native';

import '@/core/i18n';
import { AppError } from '@/core/errors';
import { formatLongDate } from '@/core/utils/format-date';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useRecoveryStore } from '@/features/auth/hooks/recovery-store';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';
import { useToastStore } from '@/features/feedback/hooks/toast-store';
import { linksRepository } from '@/features/links/data/links-repository';
import { onboardingRepository } from '@/features/onboarding/data/onboarding-repository';
import { useOnboardingDraft } from '@/features/onboarding/hooks/onboarding-draft-store';
import { usePendingInvitation } from '@/features/onboarding/hooks/pending-invitation-store';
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

const onboarding = jest.mocked(onboardingRepository);
const today = jest.mocked(todayRepository);
const routine = jest.mocked(routineRepository);
const links = jest.mocked(linksRepository);

const STARTED_AT = '2026-12-01T10:00:00Z';
const LINKED = {
  linkId: 'link-1',
  startedAt: STARTED_AT,
  fullName: 'Ana Pérez',
  businessName: 'Nutrición Ana',
};
const ANA_PREVIEW = {
  ok: true,
  professional: {
    fullName: 'Ana Pérez',
    businessName: 'Nutrición Ana',
    specialties: ['nutrition'],
  },
} as const;

const CODE_FIELD = 'Código de invitación';
const NONE_TITLE = 'Aún no tienes profesional';
const REDEEM_BUTTON = 'Vincularme con este profesional';

/** Abre «Hoy» como lo vería un cliente con el alta completa. */
async function openToday() {
  useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
  onboarding.readState.mockResolvedValue({ completed: true, role: 'client' });
  await renderApp('/client');
  await waitFor(() => {
    expect(screen).toHavePathname('/client');
  });
}

/** Abre «Hoy» sin profesional y entra en la pantalla del código. */
async function openRedeemScreen() {
  links.myProfessional.mockResolvedValue(null);
  await openToday();
  await fireEvent.press(await screen.findByRole('button', { name: 'Introducir mi código' }));
  await waitFor(() => {
    expect(screen).toHavePathname('/client/invitation-code');
  });
}

async function typeCode(value: string) {
  await fireEvent.changeText(await screen.findByLabelText(CODE_FIELD), value);
}

async function checkCode(value: string) {
  await typeCode(value);
  await fireEvent.press(screen.getByRole('button', { name: 'Comprobar código' }));
  await screen.findByText('¿Es tu profesional?');
}

beforeEach(() => {
  mockNativeSettings();
  today.activeDiet.mockReset().mockResolvedValue(null);
  routine.activeRoutine.mockReset().mockResolvedValue(null);
  onboarding.readState.mockReset();
  onboarding.previewInvitation.mockReset().mockResolvedValue(ANA_PREVIEW);
  links.myProfessional.mockReset();
  links.redeem.mockReset().mockResolvedValue(undefined);
  links.endLink.mockReset().mockResolvedValue(undefined);
  useSessionStore.setState(LOADING_SESSION);
  useRecoveryStore.setState({ pending: false });
  useOnboardingDraft.getState().reset();
  usePendingInvitation.getState().clear();
  useToastStore.setState({ toast: null });
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('el profesional del cliente (T3.3)', () => {
  describe('«Hoy»', () => {
    it('con profesional enseña su nombre, su negocio y desde cuándo', async () => {
      links.myProfessional.mockResolvedValue(LINKED);

      await openToday();

      expect(await screen.findByText('Ana Pérez')).toBeOnTheScreen();
      expect(screen.getByText('Negocio: Nutrición Ana')).toBeOnTheScreen();
      expect(
        screen.getByText(`Trabajáis juntos desde el ${formatLongDate(STARTED_AT)}.`),
      ).toBeOnTheScreen();
      expect(screen.queryByText(NONE_TITLE)).toBeNull();
    });

    it('un profesional sin negocio no enseña esa línea', async () => {
      links.myProfessional.mockResolvedValue({ ...LINKED, businessName: null });

      await openToday();

      await screen.findByText('Ana Pérez');
      expect(screen.queryByText(/^Negocio:/)).toBeNull();
    });

    it('sin profesional lo dice y ofrece introducir el código, sin aviso de enlace', async () => {
      links.myProfessional.mockResolvedValue(null);

      await openToday();

      expect(await screen.findByText(NONE_TITLE)).toBeOnTheScreen();
      expect(screen.getByRole('button', { name: 'Introducir mi código' })).toBeOnTheScreen();
      expect(
        screen.queryByText('Has abierto una invitación: tu código ya está escrito.'),
      ).toBeNull();
    });

    it('con un enlace de invitación abierto avisa de que el código ya está escrito', async () => {
      links.myProfessional.mockResolvedValue(null);
      usePendingInvitation.getState().save('ABCD2345');

      await openToday();

      expect(
        await screen.findByText('Has abierto una invitación: tu código ya está escrito.'),
      ).toBeOnTheScreen();
    });

    it('si no se puede leer, dice por qué y «Reintentar» lo vuelve a pedir', async () => {
      links.myProfessional.mockRejectedValueOnce(new AppError('forbidden'));
      links.myProfessional.mockResolvedValue(LINKED);

      await openToday();

      expect(await screen.findByText('No tienes permiso para hacer esto.')).toBeOnTheScreen();
      await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));

      expect(await screen.findByText('Ana Pérez')).toBeOnTheScreen();
      expect(links.myProfessional).toHaveBeenCalledTimes(2);
    });
  });

  describe('canje del código', () => {
    it('comprueba el código normalizado, enseña quién invita y no canjea hasta confirmar', async () => {
      await openRedeemScreen();

      await checkCode(' abcd-2345 ');

      expect(onboarding.previewInvitation).toHaveBeenCalledWith('ABCD2345');
      expect(screen.getByText('Ana Pérez')).toBeOnTheScreen();
      expect(links.redeem).not.toHaveBeenCalled();
    });

    it('al confirmar canjea el código y vuelve a «Hoy», donde ya sale su profesional', async () => {
      await openRedeemScreen();
      await checkCode('abcd2345');
      links.myProfessional.mockResolvedValue(LINKED);

      await fireEvent.press(screen.getByRole('button', { name: REDEEM_BUTTON }));

      await waitFor(() => {
        expect(screen).toHavePathname('/client');
      });
      expect(links.redeem).toHaveBeenCalledTimes(1);
      expect(links.redeem).toHaveBeenCalledWith('ABCD2345');
      expect(await screen.findByText('Ana Pérez')).toBeOnTheScreen();
      expect(screen.queryByText(NONE_TITLE)).toBeNull();
    });

    it('el código de un enlace de invitación llega escrito, sin comprobarse solo', async () => {
      usePendingInvitation.getState().save('ABCD2345');
      await openRedeemScreen();

      expect((await screen.findByLabelText(CODE_FIELD)).props.value).toBe('ABCD2345');
      expect(onboarding.previewInvitation).not.toHaveBeenCalled();
    });

    it('un canje que falla enseña el texto de su código, se queda en la pantalla y deja elegir otro código', async () => {
      links.redeem.mockRejectedValue(new AppError('invitation_invalid'));
      await openRedeemScreen();
      await checkCode('ABCD2345');

      await fireEvent.press(screen.getByRole('button', { name: REDEEM_BUTTON }));

      expect(await screen.findByText('El código de invitación no es válido.')).toBeOnTheScreen();
      expect(screen).toHavePathname('/client/invitation-code');

      await fireEvent.press(screen.getByRole('button', { name: 'Usar otro código' }));

      expect(await screen.findByLabelText(CODE_FIELD)).toBeOnTheScreen();
      expect(screen.queryByText('El código de invitación no es válido.')).toBeNull();
      // TanStack avisa del `reset()` en el siguiente tick (setTimeout 0) y `renderApp` usa timers falsos: se avanza ese tick,
      // como pasa solo en el móvil mientras la persona escribe el código siguiente.
      await act(async () => {
        await jest.advanceTimersByTimeAsync(0);
      });
      // El fallo anterior no reaparece en la tarjeta del código siguiente.
      await checkCode('WXYZ6789');
      expect(screen.queryByText('El código de invitación no es válido.')).toBeNull();
    });

    it.each([
      ['invitation_expired', 'El código de invitación ha caducado.'],
      ['rate_limited', 'Demasiados intentos. Espera un poco antes de volver a probar.'],
    ] as const)(
      'un canje que falla con «%s» enseña su texto y se queda en la pantalla',
      async (code, text) => {
        links.redeem.mockRejectedValue(new AppError(code));
        await openRedeemScreen();
        await checkCode('ABCD2345');

        await fireEvent.press(screen.getByRole('button', { name: REDEEM_BUTTON }));

        expect(await screen.findByText(text)).toBeOnTheScreen();
        expect(screen).toHavePathname('/client/invitation-code');
      },
    );

    it('si el vínculo ya existía (otro dispositivo) vuelve a «Hoy», que ya enseña a su profesional', async () => {
      links.redeem.mockRejectedValue(new AppError('already_linked'));
      await openRedeemScreen();
      await checkCode('ABCD2345');
      links.myProfessional.mockResolvedValue(LINKED);

      await fireEvent.press(screen.getByRole('button', { name: REDEEM_BUTTON }));

      await waitFor(() => {
        expect(screen).toHavePathname('/client');
      });
      expect(await screen.findByText('Ana Pérez')).toBeOnTheScreen();
      expect(screen.queryByText('Ya estás vinculado con un profesional.')).toBeNull();
    });

    it('un código que no vale en la comprobación no llega a canjearse', async () => {
      onboarding.previewInvitation.mockResolvedValue({ ok: false, error: 'invitation_expired' });
      await openRedeemScreen();
      await typeCode('ABCD2345');

      await fireEvent.press(screen.getByRole('button', { name: 'Comprobar código' }));

      expect(await screen.findByText('El código de invitación ha caducado.')).toBeOnTheScreen();
      expect(links.redeem).not.toHaveBeenCalled();
    });

    it('«Atrás» vuelve a «Hoy» sin canjear nada', async () => {
      await openRedeemScreen();

      await testRouter.back();

      await waitFor(() => {
        expect(screen).toHavePathname('/client');
      });
      expect(links.redeem).not.toHaveBeenCalled();
    });
  });
});

describe('dejar a mi profesional (T3.5)', () => {
  const LEAVE = 'Dejar a mi profesional';

  /** Los botones que `Alert.alert` recibió en su última llamada. */
  function alertButtons(alert: jest.SpyInstance) {
    const buttons = alert.mock.calls.at(-1)?.[2];
    if (!Array.isArray(buttons)) {
      throw new Error('No se abrió ninguna confirmación.');
    }
    return buttons as { text: string; style?: string; onPress?: () => void }[];
  }

  /** Abre «Hoy» con profesional y pulsa «Dejar a mi profesional»: queda abierta la confirmación. */
  async function openConfirmation() {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    links.myProfessional.mockResolvedValueOnce(LINKED);
    await openToday();
    await fireEvent.press(await screen.findByRole('button', { name: LEAVE }));
    return alert;
  }

  async function confirm(alert: jest.SpyInstance) {
    await act(async () => {
      alertButtons(alert)
        .find((button) => button.style === 'destructive')
        ?.onPress?.();
    });
  }

  it('pide confirmación diciendo qué pasa y no termina nada hasta confirmar', async () => {
    const alert = await openConfirmation();

    expect(alert).toHaveBeenCalledTimes(1);
    expect(alert.mock.calls[0]?.[0]).toBe('¿Dejar a tu profesional?');
    expect(alert.mock.calls[0]?.[1]).toBe(
      'Ana Pérez dejará de ver tus datos y tus planes activos se archivarán. Tus datos siguen siendo tuyos y podrás vincularte con otro profesional con un código nuevo.',
    );
    const cancel = alertButtons(alert).find((button) => button.style === 'cancel');
    expect(cancel?.text).toBe('Cancelar');
    expect(cancel?.onPress).toBeUndefined();
    expect(links.endLink).not.toHaveBeenCalled();
    expect(screen.getByText('Ana Pérez')).toBeOnTheScreen();
  });

  it('al confirmar termina ese vínculo y «Hoy» pasa a «Aún no tienes profesional»', async () => {
    const alert = await openConfirmation();
    links.myProfessional.mockResolvedValue(null);

    await confirm(alert);

    await waitFor(() => {
      expect(links.endLink).toHaveBeenCalledWith('link-1');
    });
    expect(await screen.findByText(NONE_TITLE)).toBeOnTheScreen();
    expect(screen.queryByText('Ana Pérez')).toBeNull();
    // Y ya puede vincularse con otro: el botón del canje sigue ahí (T3.3).
    expect(screen.getByRole('button', { name: 'Introducir mi código' })).toBeOnTheScreen();
  });

  it('mientras se envía el botón está ocupado, y al acabar la tarjeta se actualiza', async () => {
    const alert = await openConfirmation();
    let finish: () => void = () => undefined;
    links.endLink.mockReturnValue(
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
    );
    links.myProfessional.mockResolvedValue(null);

    await confirm(alert);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: LEAVE })).toBeBusy();
    });
    expect(links.endLink).toHaveBeenCalledTimes(1);

    await act(async () => {
      finish();
    });
    expect(await screen.findByText(NONE_TITLE)).toBeOnTheScreen();
  });

  it('en cuanto el servidor confirma, la tarjeta deja de enseñar al profesional sin esperar a la relectura', async () => {
    const alert = await openConfirmation();
    let reread: (professional: null) => void = () => undefined;
    links.myProfessional.mockReturnValue(
      new Promise<null>((resolve) => {
        reread = resolve;
      }),
    );

    await confirm(alert);

    // La relectura sigue en curso (la segunda llamada no ha respondido) y la tarjeta ya no es la del profesional.
    await waitFor(() => {
      expect(links.myProfessional).toHaveBeenCalledTimes(2);
    });
    expect(links.endLink).toHaveBeenCalledTimes(1);
    expect(await screen.findByText(NONE_TITLE)).toBeOnTheScreen();
    expect(screen.queryByText('Ana Pérez')).toBeNull();

    await act(async () => {
      reread(null);
    });
    expect(screen.getByText(NONE_TITLE)).toBeOnTheScreen();
  });

  it('si el servidor confirma y la relectura falla, la tarjeta no sigue enseñando al profesional', async () => {
    const alert = await openConfirmation();
    links.myProfessional.mockRejectedValue(new AppError('forbidden'));

    await confirm(alert);

    expect(await screen.findByText(NONE_TITLE)).toBeOnTheScreen();
    expect(screen.queryByText('Ana Pérez')).toBeNull();
    expect(links.myProfessional).toHaveBeenCalledTimes(2);
  });

  it('un fallo pasajero avisa con «Reintentar», que repite el envío sin volver a preguntar', async () => {
    const alert = await openConfirmation();
    links.endLink.mockRejectedValueOnce(new AppError('network'));

    await confirm(alert);

    expect(
      await screen.findByText('No hay conexión. Comprueba tu red e inténtalo de nuevo.'),
    ).toBeOnTheScreen();
    // El vínculo sigue en pantalla: no se ha terminado.
    expect(screen.getByText('Ana Pérez')).toBeOnTheScreen();
    links.myProfessional.mockResolvedValue(null);

    await fireEvent.press(
      within(screen.getByTestId('toast')).getByRole('button', { name: 'Reintentar' }),
    );

    expect(await screen.findByText(NONE_TITLE)).toBeOnTheScreen();
    expect(links.endLink).toHaveBeenCalledTimes(2);
    expect(links.endLink).toHaveBeenLastCalledWith('link-1');
    expect(alert).toHaveBeenCalledTimes(1);
  });

  it('un fallo que no se arregla repitiendo avisa con su texto y sin «Reintentar»', async () => {
    const alert = await openConfirmation();
    links.endLink.mockRejectedValue(new AppError('forbidden'));

    await confirm(alert);

    expect(await screen.findByText('No tienes permiso para hacer esto.')).toBeOnTheScreen();
    expect(
      within(screen.getByTestId('toast')).queryByRole('button', { name: 'Reintentar' }),
    ).toBeNull();
    expect(screen.getByRole('button', { name: LEAVE })).not.toBeBusy();
  });

  it('también si falla vuelve a leer el vínculo (puede que ya lo hubieran terminado desde otro sitio)', async () => {
    const alert = await openConfirmation();
    links.endLink.mockRejectedValue(new AppError('forbidden'));
    links.myProfessional.mockResolvedValue(null);

    await confirm(alert);

    expect(await screen.findByText(NONE_TITLE)).toBeOnTheScreen();
    expect(links.myProfessional).toHaveBeenCalledTimes(2);
  });
});
