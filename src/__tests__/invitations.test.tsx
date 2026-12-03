import { onlineManager } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { testRouter } from 'expo-router/testing-library';
import { Alert, Share } from 'react-native';

import '@/core/i18n';
import { AppError } from '@/core/errors';
import { formatLongDate } from '@/core/utils/format-date';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useRecoveryStore } from '@/features/auth/hooks/recovery-store';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';
import { useToastStore } from '@/features/feedback/hooks/toast-store';
import { clientsRepository } from '@/features/clients/data/clients-repository';
import { invitationsRepository } from '@/features/invitations/data/invitations-repository';
import type { Invitation } from '@/features/invitations/domain/invitation';
import { onboardingRepository } from '@/features/onboarding/data/onboarding-repository';
import { useOnboardingDraft } from '@/features/onboarding/hooks/onboarding-draft-store';
import { renderApp } from '@/testing/render-app';
import { mockNativeSettings } from '@/ui/test-utils';

jest.mock('@/features/clients/data/clients-repository', () => ({
  CLIENT_LIST_LIMIT: 500,
  clientsRepository: { list: jest.fn() },
}));
jest.mock('@/features/invitations/data/invitations-repository', () => ({
  INVITATION_LIST_LIMIT: 100,
  invitationsRepository: { list: jest.fn(), create: jest.fn(), revoke: jest.fn() },
}));
jest.mock('@/features/onboarding/data/onboarding-repository', () => ({
  onboardingRepository: {
    readState: jest.fn(),
    previewInvitation: jest.fn(),
    completeOnboarding: jest.fn(),
    recordConsent: jest.fn(),
  },
}));

// El dominio de los enlaces lo fija cada compilación (`extra.inviteLinkHost`); aquí lo decide cada prueba.
const mockInviteLinkHost = jest.fn<string | null, []>();
jest.mock('@/core/config/invite-link', () => ({
  readInviteLinkHost: () => mockInviteLinkHost(),
}));

const invitations = jest.mocked(invitationsRepository);
const clients = jest.mocked(clientsRepository);
const onboarding = jest.mocked(onboardingRepository);

const DAY_MS = 24 * 60 * 60 * 1000;
const inDays = (days: number) => new Date(Date.now() + days * DAY_MS).toISOString();

function invitation(overrides: Partial<Invitation> = {}): Invitation {
  return {
    id: 'inv-1',
    code: '7K3M9Q2X',
    status: 'pending',
    createdAt: inDays(-2),
    expiresAt: inDays(5),
    redeemedAt: null,
    ...overrides,
  };
}

/** Abre la pantalla de invitaciones como lo haría un profesional con el alta completa. */
async function openInvitations({ offline = false }: { offline?: boolean } = {}) {
  useSessionStore.getState().applySession(fakeAuthSession('pro-1'));
  onboarding.readState.mockResolvedValue({ completed: true, role: 'professional' });
  const app = await renderApp('/professional');
  await waitFor(() => {
    expect(screen).toHavePathname('/professional');
  });
  // Sin red desde el principio la zona no se abriría (el alta también se lee): se pierde justo antes de entrar.
  if (offline) {
    onlineManager.setOnline(false);
  }
  await testRouter.navigate('/professional/invitations');
  await screen.findByRole('button', { name: 'Crear invitación' });
  return app;
}

beforeEach(() => {
  mockNativeSettings();
  invitations.list.mockReset().mockResolvedValue([]);
  clients.list.mockReset().mockResolvedValue([]);
  invitations.create.mockReset();
  invitations.revoke.mockReset();
  onboarding.readState.mockReset();
  mockInviteLinkHost.mockReset().mockReturnValue(null);
  useSessionStore.setState(LOADING_SESSION);
  useRecoveryStore.setState({ pending: false });
  useOnboardingDraft.getState().reset();
  useToastStore.setState({ toast: null });
});

afterEach(() => {
  jest.restoreAllMocks();
  onlineManager.setOnline(true);
});

describe('invitaciones del profesional (T3.1)', () => {
  describe('entrada', () => {
    it('la pestaña Clientes ofrece «Invitar a un cliente» y lleva a la pantalla de invitaciones', async () => {
      useSessionStore.getState().applySession(fakeAuthSession('pro-1'));
      onboarding.readState.mockResolvedValue({ completed: true, role: 'professional' });
      await renderApp('/professional');
      await waitFor(() => {
        expect(screen).toHavePathname('/professional');
      });
      await testRouter.navigate('/professional/clients');

      await fireEvent.press(await screen.findByRole('button', { name: 'Invitar a un cliente' }));

      await waitFor(() => {
        expect(screen).toHavePathname('/professional/invitations');
      });
      expect(await screen.findByRole('button', { name: 'Crear invitación' })).toBeOnTheScreen();
    });
  });

  describe('lista', () => {
    it('sin invitaciones lo dice y deja crear la primera', async () => {
      await openInvitations();

      expect(
        await screen.findByText('Todavía no has creado ninguna invitación.'),
      ).toBeOnTheScreen();
      expect(screen.getByRole('button', { name: 'Crear invitación' })).toBeOnTheScreen();
      expect(invitations.list).toHaveBeenCalledTimes(1);
    });

    it('enseña las activas con su código y su caducidad, y las anteriores con lo que pasó', async () => {
      const active = invitation({ id: 'a', code: '7K3M9Q2X', expiresAt: inDays(5) });
      const redeemed = invitation({
        id: 'r',
        code: 'AAAABBBB',
        status: 'redeemed',
        redeemedAt: inDays(-1),
      });
      const revoked = invitation({ id: 'v', code: 'CCCCDDDD', status: 'revoked' });
      // «pending» con la fecha pasada: la fila no lo sabe, la pantalla sí.
      const lapsed = invitation({
        id: 'e',
        code: 'EEEEFFFF',
        createdAt: inDays(-10),
        expiresAt: inDays(-3),
      });
      invitations.list.mockResolvedValue([active, redeemed, revoked, lapsed]);

      await openInvitations();

      expect(await screen.findByRole('header', { name: 'Activas' })).toBeOnTheScreen();
      expect(screen.getByText('7K3M-9Q2X')).toBeOnTheScreen();
      expect(screen.getByText(`Caduca el ${formatLongDate(active.expiresAt)}`)).toBeOnTheScreen();
      expect(screen.getByRole('header', { name: 'Anteriores' })).toBeOnTheScreen();
      expect(screen.getByText('AAAA-BBBB')).toBeOnTheScreen();
      expect(screen.getByText(`Canjeada el ${formatLongDate(inDays(-1))}`)).toBeOnTheScreen();
      expect(screen.getByText('Revocada')).toBeOnTheScreen();
      expect(screen.getByText(`Caducó el ${formatLongDate(lapsed.expiresAt)}`)).toBeOnTheScreen();
      // Solo la activa se puede compartir o revocar.
      expect(screen.getAllByRole('button', { name: /^Compartir la invitación/ })).toHaveLength(1);
      expect(screen.getAllByRole('button', { name: /^Revocar la invitación/ })).toHaveLength(1);
    });

    it('el lector de pantalla recibe el código deletreado', async () => {
      invitations.list.mockResolvedValue([invitation()]);

      await openInvitations();

      expect(
        await screen.findByLabelText('Código de invitación: 7 K 3 M 9 Q 2 X'),
      ).toBeOnTheScreen();
    });

    it('si solo hay anteriores, avisa de que no hay activas', async () => {
      invitations.list.mockResolvedValue([invitation({ status: 'revoked' })]);

      await openInvitations();

      expect(
        await screen.findByText(
          'No tienes invitaciones activas. Crea una para invitar a un cliente.',
        ),
      ).toBeOnTheScreen();
      expect(screen.getByRole('header', { name: 'Anteriores' })).toBeOnTheScreen();
    });

    it('sin red y sin datos no se queda cargando: enseña el error de red y se recupera al volver', async () => {
      invitations.list.mockResolvedValue([invitation()]);
      await openInvitations({ offline: true });

      expect(
        await screen.findByText('No hay conexión. Comprueba tu red e inténtalo de nuevo.'),
      ).toBeOnTheScreen();
      expect(screen.queryByText('Cargando invitaciones…')).toBeNull();
      expect(invitations.list).not.toHaveBeenCalled();

      await act(async () => {
        onlineManager.setOnline(true);
      });

      expect(await screen.findByText('7K3M-9Q2X')).toBeOnTheScreen();
      expect(
        screen.queryByText('No hay conexión. Comprueba tu red e inténtalo de nuevo.'),
      ).toBeNull();
    });

    it('si no se puede leer enseña el texto del error y «Reintentar» vuelve a pedirla', async () => {
      invitations.list.mockRejectedValueOnce(new AppError('forbidden'));
      await openInvitations();
      expect(await screen.findByText('No tienes permiso para hacer esto.')).toBeOnTheScreen();

      invitations.list.mockResolvedValue([invitation()]);
      await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));

      expect(await screen.findByText('7K3M-9Q2X')).toBeOnTheScreen();
      expect(screen.queryByText('No tienes permiso para hacer esto.')).toBeNull();
    });
  });

  describe('crear', () => {
    it('crea la invitación y la lista se vuelve a leer con el código nuevo', async () => {
      const created = invitation({ id: 'new', code: 'NEWCODE1' });
      invitations.list.mockResolvedValueOnce([]).mockResolvedValue([created]);
      invitations.create.mockResolvedValue(created);
      await openInvitations();

      await fireEvent.press(screen.getByRole('button', { name: 'Crear invitación' }));

      expect(await screen.findByText('NEWC-ODE1')).toBeOnTheScreen();
      expect(invitations.create).toHaveBeenCalledTimes(1);
      expect(invitations.list).toHaveBeenCalledTimes(2);
    });

    it('si el servidor lo rechaza avisa con el texto de su código y el botón sigue disponible', async () => {
      invitations.create.mockRejectedValue(new AppError('too_many_invitations'));
      await openInvitations();

      await fireEvent.press(screen.getByRole('button', { name: 'Crear invitación' }));

      expect(
        await screen.findByText(
          'Ya tienes 50 invitaciones activas. Revoca alguna o espera a que caduquen.',
        ),
      ).toBeOnTheScreen();
      expect(screen.getByRole('button', { name: 'Crear invitación' })).not.toBeDisabled();
      // Tras un fallo también se vuelve a leer la lista: otro dispositivo pudo cambiarla.
      await waitFor(() => {
        expect(invitations.list).toHaveBeenCalledTimes(2);
      });
    });

    it('sin red ofrece reintentar y el reintento vuelve a crearla', async () => {
      const created = invitation({ id: 'new', code: 'NEWCODE1' });
      invitations.create.mockRejectedValueOnce(new AppError('network'));
      await openInvitations();

      await fireEvent.press(screen.getByRole('button', { name: 'Crear invitación' }));
      expect(
        await screen.findByText('No hay conexión. Comprueba tu red e inténtalo de nuevo.'),
      ).toBeOnTheScreen();

      invitations.create.mockResolvedValue(created);
      invitations.list.mockResolvedValue([created]);
      await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));

      expect(await screen.findByText('NEWC-ODE1')).toBeOnTheScreen();
      expect(invitations.create).toHaveBeenCalledTimes(2);
    });
  });

  describe('compartir', () => {
    it('abre la hoja de compartir con el código y la caducidad, sin datos del cliente', async () => {
      const share = jest
        .spyOn(Share, 'share')
        .mockResolvedValue({ action: Share.sharedAction, activityType: undefined });
      const active = invitation();
      invitations.list.mockResolvedValue([active]);
      await openInvitations();

      await fireEvent.press(
        await screen.findByRole('button', { name: 'Compartir la invitación 7 K 3 M 9 Q 2 X' }),
      );

      expect(share).toHaveBeenCalledTimes(1);
      expect(share).toHaveBeenCalledWith({
        message:
          'Te invito a evocoach. Instala la app, crea tu cuenta y escribe este código de invitación ' +
          `cuando te lo pida: 7K3M-9Q2X. Caduca el ${formatLongDate(active.expiresAt)}.`,
      });
    });

    it('con dominio de enlaces (T3.2) el mensaje lleva el enlace y sigue llevando el código', async () => {
      mockInviteLinkHost.mockReturnValue('evocoach.es');
      const share = jest
        .spyOn(Share, 'share')
        .mockResolvedValue({ action: Share.sharedAction, activityType: undefined });
      const active = invitation();
      invitations.list.mockResolvedValue([active]);
      await openInvitations();

      await fireEvent.press(
        await screen.findByRole('button', { name: 'Compartir la invitación 7 K 3 M 9 Q 2 X' }),
      );

      expect(share).toHaveBeenCalledTimes(1);
      expect(share).toHaveBeenCalledWith({
        message:
          'Te invito a evocoach. Abre este enlace para crear tu cuenta: https://evocoach.es/invite/7K3M9Q2X ' +
          `Si la app te pide un código de invitación, escribe 7K3M-9Q2X. Caduca el ${formatLongDate(active.expiresAt)}.`,
      });
    });

    it('si la hoja no se puede abrir avisa y no rompe la pantalla', async () => {
      jest.spyOn(Share, 'share').mockRejectedValue(new Error('no activity'));
      invitations.list.mockResolvedValue([invitation()]);
      await openInvitations();

      await fireEvent.press(
        await screen.findByRole('button', { name: 'Compartir la invitación 7 K 3 M 9 Q 2 X' }),
      );

      expect(await screen.findByText('Algo ha salido mal. Inténtalo de nuevo.')).toBeOnTheScreen();
      expect(screen.getByText('7K3M-9Q2X')).toBeOnTheScreen();
    });
  });

  describe('revocar', () => {
    /** Los botones que `Alert.alert` recibió en su última llamada. */
    function alertButtons(alert: jest.SpyInstance) {
      const buttons = alert.mock.calls.at(-1)?.[2];
      if (!Array.isArray(buttons)) {
        throw new Error('No se abrió ninguna confirmación.');
      }
      return buttons as { text: string; style?: string; onPress?: () => void }[];
    }

    it('pide confirmación y, al confirmar, revoca esa invitación y relee la lista', async () => {
      const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
      const active = invitation({ id: 'a' });
      invitations.list
        .mockResolvedValueOnce([active])
        .mockResolvedValue([{ ...active, status: 'revoked' }]);
      invitations.revoke.mockResolvedValue({ ...active, status: 'revoked' });
      await openInvitations();

      await fireEvent.press(
        await screen.findByRole('button', { name: 'Revocar la invitación 7 K 3 M 9 Q 2 X' }),
      );

      expect(alert).toHaveBeenCalledTimes(1);
      expect(alert.mock.calls[0]?.[0]).toBe('¿Revocar la invitación?');
      expect(alert.mock.calls[0]?.[1]).toBe(
        'El código 7K3M-9Q2X dejará de valer. Si ya se lo diste a alguien, tendrás que crear otro.',
      );
      // Todavía no se ha revocado: falta confirmar.
      expect(invitations.revoke).not.toHaveBeenCalled();

      const confirm = alertButtons(alert).find((button) => button.style === 'destructive');
      expect(confirm?.text).toBe('Revocar');
      await act(async () => {
        confirm?.onPress?.();
      });

      await waitFor(() => {
        expect(invitations.revoke).toHaveBeenCalledWith('a');
      });
      expect(await screen.findByText('Revocada')).toBeOnTheScreen();
      expect(
        await screen.findByText(
          'No tienes invitaciones activas. Crea una para invitar a un cliente.',
        ),
      ).toBeOnTheScreen();
    });

    it('mientras revoca, solo el botón de esa invitación está ocupado y el de la otra no deja revocar a la vez', async () => {
      const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
      const first = invitation({ id: 'a', code: '7K3M9Q2X', expiresAt: inDays(3) });
      const second = invitation({ id: 'b', code: 'AAAABBBB', expiresAt: inDays(6) });
      invitations.list.mockResolvedValue([first, second]);
      let finish: (revoked: Invitation) => void = () => undefined;
      invitations.revoke.mockReturnValue(
        new Promise<Invitation>((resolve) => {
          finish = resolve;
        }),
      );
      await openInvitations();

      await fireEvent.press(
        await screen.findByRole('button', { name: 'Revocar la invitación 7 K 3 M 9 Q 2 X' }),
      );
      await act(async () => {
        alertButtons(alert)
          .find((button) => button.style === 'destructive')
          ?.onPress?.();
      });

      await waitFor(() => {
        expect(
          screen.getByRole('button', { name: 'Revocar la invitación 7 K 3 M 9 Q 2 X' }),
        ).toBeBusy();
      });
      const other = screen.getByRole('button', { name: 'Revocar la invitación A A A A B B B B' });
      expect(other).not.toBeBusy();
      expect(other).toBeDisabled();

      await act(async () => {
        finish({ ...first, status: 'revoked' });
      });
      await waitFor(() => {
        expect(
          screen.getByRole('button', { name: 'Revocar la invitación 7 K 3 M 9 Q 2 X' }),
        ).not.toBeBusy();
      });
    });

    it('cancelar no revoca nada', async () => {
      const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
      invitations.list.mockResolvedValue([invitation()]);
      await openInvitations();

      await fireEvent.press(
        await screen.findByRole('button', { name: 'Revocar la invitación 7 K 3 M 9 Q 2 X' }),
      );

      const cancel = alertButtons(alert).find((button) => button.style === 'cancel');
      expect(cancel?.text).toBe('Cancelar');
      expect(cancel?.onPress).toBeUndefined();
      expect(invitations.revoke).not.toHaveBeenCalled();
    });

    it('si ya la habían canjeado avisa con el texto de su código', async () => {
      const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
      const active = invitation({ id: 'a' });
      invitations.list.mockResolvedValue([active]);
      invitations.revoke.mockRejectedValue(new AppError('invalid_invitation_state'));
      await openInvitations();

      await fireEvent.press(
        await screen.findByRole('button', { name: 'Revocar la invitación 7 K 3 M 9 Q 2 X' }),
      );
      await act(async () => {
        alertButtons(alert)
          .find((button) => button.style === 'destructive')
          ?.onPress?.();
      });

      expect(
        await screen.findByText('Esa invitación ya se ha canjeado y no se puede cambiar.'),
      ).toBeOnTheScreen();
      const toast = screen.getByTestId('toast');
      expect(within(toast).queryByRole('button', { name: 'Reintentar' })).toBeNull();
    });
  });
});
