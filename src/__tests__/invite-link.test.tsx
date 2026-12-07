import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';

import '@/core/i18n';
import { authRepository } from '@/features/auth/data/auth-repository';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useRecoveryStore } from '@/features/auth/hooks/recovery-store';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';
import { useToastStore } from '@/features/feedback/hooks/toast-store';
import { buildInvitationLink } from '@/features/invitations/domain/invitation';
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
jest.mock('@/features/auth/data/auth-repository', () => ({
  authRepository: { signOut: jest.fn() },
}));
jest.mock('@/features/links/data/links-repository', () => ({
  linksRepository: { myProfessional: jest.fn(), redeem: jest.fn() },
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
const auth = jest.mocked(authRepository);
const links = jest.mocked(linksRepository);

const LINKED = {
  linkId: 'link-1',
  startedAt: '2026-12-01T10:00:00Z',
  fullName: 'Ana Pérez',
  businessName: null,
};

const CODE = '7K3M9Q2X';
const INVALID_CODE_TEXT = 'El código de invitación no es válido.';
const CODE_FIELD = 'Código de invitación';

type Who = 'signed-out' | 'needs-onboarding' | 'professional' | 'client';

/** Deja la app como la vería cada tipo de persona al abrir un enlace. */
function setUp(who: Who) {
  if (who === 'signed-out') {
    useSessionStore.getState().applySession(null);
    return;
  }
  useSessionStore.getState().applySession(fakeAuthSession('u-1'));
  onboarding.readState.mockResolvedValue(
    who === 'needs-onboarding' ? { completed: false, role: null } : { completed: true, role: who },
  );
}

const unsubscribers: (() => void)[] = [];

/** Los valores que va tomando el código pendiente desde ahora (distingue «se borró» de «nunca se guardó»). */
function recordPendingCodes(): (string | null)[] {
  const seen: (string | null)[] = [];
  unsubscribers.push(
    usePendingInvitation.subscribe((state) => {
      seen.push(state.code);
    }),
  );
  return seen;
}

beforeEach(() => {
  mockNativeSettings();
  today.activeDiet.mockReset().mockResolvedValue(null);
  routine.activeRoutine.mockReset().mockResolvedValue(null);
  onboarding.readState.mockReset();
  onboarding.previewInvitation.mockReset();
  auth.signOut.mockReset().mockResolvedValue({ ok: true });
  links.myProfessional.mockReset().mockResolvedValue(null);
  links.redeem.mockReset();
  useSessionStore.setState(LOADING_SESSION);
  useRecoveryStore.setState({ pending: false });
  useOnboardingDraft.getState().reset();
  usePendingInvitation.getState().clear();
  useToastStore.setState({ toast: null });
});

afterEach(() => {
  unsubscribers.splice(0).forEach((unsubscribe) => {
    unsubscribe();
  });
  jest.restoreAllMocks();
});

describe('enlace de invitación (T3.2)', () => {
  describe('sin sesión', () => {
    it('abre el acceso y guarda el código para el alta', async () => {
      setUp('signed-out');

      await renderApp(`/invite/${CODE}`);

      await waitFor(() => {
        expect(screen).toHavePathname('/login');
      });
      expect(usePendingInvitation.getState().code).toBe(CODE);
      expect(screen.queryByText(INVALID_CODE_TEXT)).toBeNull();
    });

    it('guarda el código normalizado aunque el enlace venga en minúsculas y con guion', async () => {
      setUp('signed-out');

      await renderApp('/invite/7k3m-9q2x');

      await waitFor(() => {
        expect(usePendingInvitation.getState().code).toBe(CODE);
      });
    });

    it('un código que no es un código avisa, no se guarda y sigue el acceso', async () => {
      setUp('signed-out');

      await renderApp('/invite/ABC');

      expect(await screen.findByText(INVALID_CODE_TEXT)).toBeOnTheScreen();
      await waitFor(() => {
        expect(screen).toHavePathname('/login');
      });
      expect(usePendingInvitation.getState().code).toBeNull();
    });

    it('el código sobrevive a entrar o crear la cuenta: el alta lo recibe', async () => {
      setUp('signed-out');
      await renderApp(`/invite/${CODE}`);
      await waitFor(() => {
        expect(screen).toHavePathname('/login');
      });

      onboarding.readState.mockResolvedValue({ completed: false, role: null });
      await act(async () => {
        useSessionStore.getState().applySession(fakeAuthSession('u-1'));
      });

      await waitFor(() => {
        expect(screen).toHavePathname('/role');
      });
      expect(usePendingInvitation.getState().code).toBe(CODE);
      expect(screen.getByText(/Has abierto una invitación/)).toBeOnTheScreen();
    });

    it('cerrar sesión no borra el código: quien abrió el enlace puede entrar con otra cuenta', async () => {
      setUp('needs-onboarding');
      usePendingInvitation.getState().save(CODE);
      await renderApp('/role');
      await waitFor(() => {
        expect(screen).toHavePathname('/role');
      });

      await act(async () => {
        useSessionStore.getState().applySession(null);
      });

      await waitFor(() => {
        expect(screen).toHavePathname('/login');
      });
      expect(usePendingInvitation.getState().code).toBe(CODE);
    });
  });

  describe('con sesión y el alta sin completar', () => {
    it('lleva a elegir el rol, avisa de la invitación y deja el código escrito al elegir cliente', async () => {
      setUp('needs-onboarding');

      await renderApp(`/invite/${CODE}`);

      await waitFor(() => {
        expect(screen).toHavePathname('/role');
      });
      expect(screen.getByText(/Has abierto una invitación/)).toBeOnTheScreen();

      await fireEvent.press(await screen.findByRole('button', { name: 'Soy cliente' }));

      await waitFor(() => {
        expect(screen).toHavePathname('/invite-code');
      });
      expect(screen.getByLabelText(CODE_FIELD).props.value).toBe(CODE);
      // Se comprueba al pulsar, no solo: abrir un enlace no gasta ninguno de los intentos por hora.
      expect(onboarding.previewInvitation).not.toHaveBeenCalled();
    });

    it('al comprobar el código del enlace enseña quién invita', async () => {
      setUp('needs-onboarding');
      onboarding.previewInvitation.mockResolvedValue({
        ok: true,
        professional: { fullName: 'Ana Pérez', businessName: null, specialties: ['nutrition'] },
      });
      await renderApp(`/invite/${CODE}`);
      await fireEvent.press(await screen.findByRole('button', { name: 'Soy cliente' }));
      await screen.findByLabelText(CODE_FIELD);

      await fireEvent.press(screen.getByRole('button', { name: 'Comprobar código' }));

      expect(await screen.findByText('Ana Pérez')).toBeOnTheScreen();
      expect(onboarding.previewInvitation).toHaveBeenCalledWith(CODE);
    });

    it('quien elige profesional sigue su camino y el código queda guardado sin estorbar', async () => {
      setUp('needs-onboarding');
      await renderApp(`/invite/${CODE}`);

      await fireEvent.press(await screen.findByRole('button', { name: 'Soy profesional' }));

      await waitFor(() => {
        expect(screen).toHavePathname('/professional-profile');
      });
    });
  });

  describe('con el alta ya completa', () => {
    it('un profesional acaba en su zona y el código se descarta', async () => {
      setUp('professional');
      const seen = recordPendingCodes();

      await renderApp(`/invite/${CODE}`);

      await waitFor(() => {
        expect(screen).toHavePathname('/professional');
      });
      // Se guardó (la ruta no sabe aún quién es la persona) y se borró al saber que ya tiene el alta hecha.
      await waitFor(() => {
        expect(seen).toEqual([CODE, null]);
      });
    });

    it('un cliente sin profesional acaba en «Hoy» con el código a mano', async () => {
      setUp('client');
      const seen = recordPendingCodes();

      await renderApp(`/invite/${CODE}`);

      await waitFor(() => {
        expect(screen).toHavePathname('/client');
      });
      expect(
        await screen.findByText('Has abierto una invitación: tu código ya está escrito.'),
      ).toBeTruthy();
      expect(usePendingInvitation.getState().code).toBe(CODE);
      expect(seen).toEqual([CODE]);
    });

    it('un cliente que ya tiene profesional descarta el código', async () => {
      setUp('client');
      links.myProfessional.mockResolvedValue(LINKED);
      const seen = recordPendingCodes();

      await renderApp(`/invite/${CODE}`);

      await waitFor(() => {
        expect(screen).toHavePathname('/client');
      });
      await waitFor(() => {
        expect(seen).toEqual([CODE, null]);
      });
    });

    it('un enlace abierto con la app ya en su zona tampoco deja el código guardado a quien ya tiene profesional', async () => {
      setUp('client');
      links.myProfessional.mockResolvedValue(LINKED);
      await renderApp('/client');
      await waitFor(() => {
        expect(screen).toHavePathname('/client');
      });
      await screen.findByText('Ana Pérez');
      const seen = recordPendingCodes();

      await act(async () => {
        router.navigate(`/invite/${CODE}`);
      });

      await waitFor(() => {
        expect(seen).toEqual([CODE, null]);
      });
      await waitFor(() => {
        expect(screen).toHavePathname('/client');
      });
    });
  });

  it('el enlace que comparte el profesional abre la ruta de la app', async () => {
    setUp('signed-out');
    const { pathname } = new URL(buildInvitationLink('evocoach.es', CODE));

    await renderApp(pathname);

    await waitFor(() => {
      expect(usePendingInvitation.getState().code).toBe(CODE);
    });
  });
});
