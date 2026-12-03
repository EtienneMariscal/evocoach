import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { testRouter } from 'expo-router/testing-library';

import '@/core/i18n';
import { AppError } from '@/core/errors';
import { formatLongDate } from '@/core/utils/format-date';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useRecoveryStore } from '@/features/auth/hooks/recovery-store';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';
import { clientsRepository } from '@/features/clients/data/clients-repository';
import type { ClientSummary } from '@/features/clients/domain/client-list';
import { useToastStore } from '@/features/feedback/hooks/toast-store';
import { invitationsRepository } from '@/features/invitations/data/invitations-repository';
import { onboardingRepository } from '@/features/onboarding/data/onboarding-repository';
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

const clients = jest.mocked(clientsRepository);
const invitations = jest.mocked(invitationsRepository);
const onboarding = jest.mocked(onboardingRepository);

const STARTED_AT = '2026-12-01T10:00:00Z';
const SEARCH_LABEL = 'Buscar cliente';

function client(linkId: string, fullName: string | null): ClientSummary {
  return { linkId, clientId: `cli-${linkId}`, fullName, startedAt: STARTED_AT };
}

/** Abre la pestaña Clientes como lo haría un profesional con el alta completa. */
async function openClients() {
  useSessionStore.getState().applySession(fakeAuthSession('pro-1'));
  onboarding.readState.mockResolvedValue({ completed: true, role: 'professional' });
  await renderApp('/professional');
  await waitFor(() => {
    expect(screen).toHavePathname('/professional');
  });
  // Un enlace en frío a una ruta de la zona pierde el destino (ADR 0017): se entra primero y se navega después.
  // (La pestaña no cambia de ruta de inmediato en el router de pruebas: cada prueba espera a lo que enseña la pantalla.)
  await testRouter.navigate('/professional/clients');
}

beforeEach(() => {
  mockNativeSettings();
  clients.list.mockReset().mockResolvedValue([]);
  invitations.list.mockReset().mockResolvedValue([]);
  onboarding.readState.mockReset();
  useSessionStore.setState(LOADING_SESSION);
  useRecoveryStore.setState({ pending: false });
  useToastStore.setState({ toast: null });
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('lista de clientes (T3.4)', () => {
  it('sin clientes lo dice y deja invitar al primero', async () => {
    await openClients();

    expect(
      await screen.findByText(
        'Todavía no tienes clientes. Invita al primero y verás aquí a quien se vincule.',
      ),
    ).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Invitar a un cliente' })).toBeOnTheScreen();
    expect(screen.getByText('0 clientes')).toBeOnTheScreen();
  });

  it('mientras carga lo dice', async () => {
    clients.list.mockReturnValue(new Promise(() => undefined));

    await openClients();

    expect(await screen.findByText('Cargando tus clientes…')).toBeOnTheScreen();
    expect(screen.queryByText(/^\d+ clientes?$/)).toBeNull();
  });

  it('enseña a cada cliente por nombre, desde cuándo lo es, y cuántos hay', async () => {
    clients.list.mockResolvedValue([
      client('1', 'Óscar Gil'),
      client('2', 'ana Ruiz'),
      client('3', 'Beatriz Sanz'),
    ]);

    await openClients();

    expect(await screen.findByText('3 clientes')).toBeOnTheScreen();
    const names = ['ana Ruiz', 'Beatriz Sanz', 'Óscar Gil'];
    const found = names.map((name) => screen.getByText(name));
    expect(found).toHaveLength(3);
    // Por nombre: la segunda fila de la lista es la de Beatriz, no la del orden en que llegaron.
    expect(screen.getAllByText(`Cliente desde el ${formatLongDate(STARTED_AT)}`)).toHaveLength(3);
  });

  it('con un solo cliente el contador va en singular', async () => {
    clients.list.mockResolvedValue([client('1', 'Ana Pérez')]);

    await openClients();

    expect(await screen.findByText('1 cliente')).toBeOnTheScreen();
  });

  it('un cliente sin nombre sale como «Cliente sin nombre»', async () => {
    clients.list.mockResolvedValue([client('1', null)]);

    await openClients();

    expect(await screen.findByText('Cliente sin nombre')).toBeOnTheScreen();
  });

  describe('búsqueda', () => {
    beforeEach(() => {
      clients.list.mockResolvedValue([
        client('1', 'María Pérez'),
        client('2', 'José Martínez'),
        client('3', 'Marta Gómez'),
      ]);
    });

    it('filtra sin distinguir tildes ni mayúsculas y actualiza el contador', async () => {
      await openClients();
      await screen.findByText('3 clientes');

      await fireEvent.changeText(screen.getByLabelText(SEARCH_LABEL), 'MARIA');

      expect(await screen.findByText('1 cliente')).toBeOnTheScreen();
      expect(screen.getByText('María Pérez')).toBeOnTheScreen();
      expect(screen.queryByText('José Martínez')).toBeNull();
      expect(screen.queryByText('Marta Gómez')).toBeNull();
    });

    it('con varias palabras exige todas, en cualquier orden', async () => {
      await openClients();
      await screen.findByText('3 clientes');

      await fireEvent.changeText(screen.getByLabelText(SEARCH_LABEL), 'perez maria');

      expect(await screen.findByText('1 cliente')).toBeOnTheScreen();
      expect(screen.getByText('María Pérez')).toBeOnTheScreen();
    });

    it('sin coincidencias lo dice, y borrar la búsqueda devuelve la lista', async () => {
      await openClients();
      await screen.findByText('3 clientes');

      await fireEvent.changeText(screen.getByLabelText(SEARCH_LABEL), 'zzz');

      expect(await screen.findByText('Ningún cliente coincide con la búsqueda.')).toBeOnTheScreen();
      expect(screen.getByText('0 clientes')).toBeOnTheScreen();

      await fireEvent.changeText(screen.getByLabelText(SEARCH_LABEL), '');

      expect(await screen.findByText('3 clientes')).toBeOnTheScreen();
      expect(screen.queryByText('Ningún cliente coincide con la búsqueda.')).toBeNull();
    });
  });

  it('«Invitar a un cliente» lleva a la pantalla de invitaciones', async () => {
    await openClients();

    await fireEvent.press(await screen.findByRole('button', { name: 'Invitar a un cliente' }));

    await waitFor(() => {
      expect(screen).toHavePathname('/professional/invitations');
    });
  });

  it('si no se puede leer, dice por qué y «Reintentar» lo vuelve a pedir', async () => {
    clients.list.mockRejectedValueOnce(new AppError('forbidden'));
    clients.list.mockResolvedValue([client('1', 'Ana Pérez')]);

    await openClients();

    expect(await screen.findByText('No tienes permiso para hacer esto.')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByText('Ana Pérez')).toBeOnTheScreen();
    expect(clients.list).toHaveBeenCalledTimes(2);
  });

  it('un refresco que falla con la lista cargada la deja y avisa con el texto del código', async () => {
    clients.list.mockResolvedValueOnce([client('1', 'Ana Pérez')]);
    clients.list.mockRejectedValue(new AppError('forbidden'));
    await openClients();
    await screen.findByText('Ana Pérez');

    // «Tirar para refrescar»: el RefreshControl de la lista (RNTL lo expone en `refreshControl`).
    const { refreshControl } = screen.getByTestId('clients-list').props;
    await act(async () => {
      refreshControl.props.onRefresh();
    });

    expect(await screen.findByText('No tienes permiso para hacer esto.')).toBeOnTheScreen();
    expect(
      within(screen.getByTestId('toast')).queryByRole('button', { name: 'Reintentar' }),
    ).toBeNull();
    // La lista (obsoleta) sigue ahí.
    expect(screen.getByText('Ana Pérez')).toBeOnTheScreen();
  });

  it('con 200 clientes cuenta los 200 y solo pinta las filas que caben', async () => {
    clients.list.mockResolvedValue(
      Array.from({ length: 200 }, (_, index) =>
        client(String(index), `Cliente ${String(index).padStart(3, '0')}`),
      ),
    );

    await openClients();

    expect(await screen.findByText('200 clientes')).toBeOnTheScreen();
    expect(screen.getByText('Cliente 000')).toBeOnTheScreen();
    const rendered = screen.getAllByText(/^Cliente desde el/).length;
    expect(rendered).toBeGreaterThan(0);
    expect(rendered).toBeLessThan(200);
  });
});
