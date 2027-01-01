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
import { dashboardRepository } from '@/features/dashboard/data/dashboard-repository';
import type { DashboardRow } from '@/features/dashboard/domain/dashboard';
import { useToastStore } from '@/features/feedback/hooks/toast-store';
import { invitationsRepository } from '@/features/invitations/data/invitations-repository';
import { onboardingRepository } from '@/features/onboarding/data/onboarding-repository';
import { plansRepository } from '@/features/plans/data/plans-repository';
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
jest.mock('@/features/plans/data/plans-repository', () => ({
  plansRepository: { active: jest.fn() },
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
const plans = jest.mocked(plansRepository);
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
  plans.active.mockReset().mockResolvedValue([]);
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

describe('grupos y estado de cada cliente (ADR 0106)', () => {
  const status = (linkId: string, overrides: Partial<DashboardRow> = {}): DashboardRow => ({
    clientId: `cli-${linkId}`,
    fullName: `Cliente ${linkId}`,
    linkStartedAt: STARTED_AT,
    lastActivityAt: STARTED_AT,
    daysInactive: 0,
    adherence7d: 92,
    adherenceComputedAt: STARTED_AT,
    lastCheckinAt: null,
    checkinsToReview: 0,
    checkinsOverdue: 0,
    flags: [],
    ...overrides,
  });
  const ALL = ['a', 'b', 'c', 'd'].map((id) => client(id, `Cliente ${id}`));

  it('pone primero a quien requiere atención, en el orden de riesgo del servidor, y al resto por nombre', async () => {
    clients.list.mockResolvedValue(ALL);
    jest
      .spyOn(dashboardRepository, 'read')
      .mockResolvedValue([
        status('c', { adherence7d: 40, flags: ['low_adherence'] }),
        status('b', { checkinsToReview: 1, flags: ['checkin_to_review'] }),
        status('a'),
      ]);
    await openClients();

    expect(await screen.findByText('Requieren atención (2)')).toBeOnTheScreen();
    expect(screen.getByRole('header', { name: 'En marcha (2)' })).toBeOnTheScreen();
    const shown = screen.getAllByText(/^(Requieren|En marcha|Cliente [a-d]$)/u);
    expect(shown.map((node) => node.props.children)).toEqual([
      'Requieren atención (2)',
      'Cliente c',
      'Cliente b',
      'En marcha (2)',
      'Cliente a',
      'Cliente d',
    ]);

    const row = within(screen.getByTestId('dashboard-row-cli-c'));
    expect(row.getByText('40 %')).toBeOnTheScreen();
    expect(row.getByText('Adherencia baja')).toBeOnTheScreen();
    // Quien no entra en el Panel no se inventa un estado: dice desde cuándo es cliente.
    expect(screen.queryByTestId('dashboard-row-cli-d')).toBeNull();
    expect(screen.getAllByText(/^Cliente desde el/u)).toHaveLength(1);
  });

  it('buscar quita también de los grupos, y el grupo vacío no se enseña', async () => {
    clients.list.mockResolvedValue(ALL);
    jest
      .spyOn(dashboardRepository, 'read')
      .mockResolvedValue([status('c', { flags: ['inactive'] })]);
    await openClients();
    await screen.findByText('Requieren atención (1)');

    await fireEvent.changeText(screen.getByLabelText(SEARCH_LABEL), 'cliente a');

    expect(await screen.findByText('En marcha (1)')).toBeOnTheScreen();
    expect(screen.queryByText(/^Requieren atención/u)).toBeNull();
  });

  it('si no se sabe cómo van, salen todos seguidos, sin grupos', async () => {
    clients.list.mockResolvedValue(ALL);
    jest.spyOn(dashboardRepository, 'read').mockRejectedValue(new AppError('forbidden'));
    await openClients();

    expect(await screen.findByText('4 clientes')).toBeOnTheScreen();
    expect(screen.queryByText(/^En marcha/u)).toBeNull();
    expect(screen.getAllByText(/^Cliente desde el/u)).toHaveLength(4);
  });

  describe('filtros', () => {
    const names = () =>
      screen.queryAllByText(/^Cliente [a-d]$/u).map((node) => node.props.children as string);
    const chip = (name: string | RegExp) => screen.findByRole('radio', { name });

    beforeEach(() => {
      clients.list.mockResolvedValue(ALL);
      plans.active.mockResolvedValue([
        { clientId: 'cli-a', kind: 'diet' },
        { clientId: 'cli-c', kind: 'diet' },
        { clientId: 'cli-c', kind: 'routine' },
      ]);
    });
    const withStatuses = () =>
      jest
        .spyOn(dashboardRepository, 'read')
        .mockResolvedValue([
          status('c', { flags: ['inactive', 'checkin_overdue'] }),
          status('b', { checkinsToReview: 1, flags: ['checkin_to_review'] }),
          status('a'),
          status('d'),
        ]);

    it('ofrece los del diseño, con cuántos hay en los dos avisos, y empieza en «Todos»', async () => {
      withStatuses();
      await openClients();
      await chip('Dieta');
      expect(
        screen.getAllByRole('radio').map((node) => node.props.accessibilityLabel as string),
      ).toEqual([
        'Todos',
        'Check-in pendiente: 2 clientes',
        'Sin registrar: 1 cliente',
        'Dieta',
        'Rutina',
      ]);
      expect(screen.getByRole('radio', { checked: true })).toHaveAccessibleName('Todos');
      expect(screen.getByText('Check-in pendiente · 2')).toBeOnTheScreen();
    });

    it('cada uno deja a los suyos, y «Todos» los devuelve', async () => {
      withStatuses();
      await openClients();
      await chip('Rutina');

      await fireEvent.press(await chip(/^Check-in pendiente/u));
      expect(names()).toEqual(['Cliente c', 'Cliente b']);
      expect(screen.getByText('2 clientes')).toBeOnTheScreen();
      expect(screen.queryByText(/^En marcha/u)).toBeNull();

      await fireEvent.press(await chip(/^Sin registrar/u));
      expect(names()).toEqual(['Cliente c']);
      await fireEvent.press(await chip('Dieta'));
      expect(names()).toEqual(['Cliente c', 'Cliente a']);
      expect(screen.getByText('En marcha (1)')).toBeOnTheScreen();
      await fireEvent.press(await chip('Rutina'));
      expect(names()).toEqual(['Cliente c']);
      await fireEvent.press(await chip('Todos'));
      expect(names()).toHaveLength(4);
    });

    it('se suma a la búsqueda, que no cambia los números; sin nadie, dice qué hacer', async () => {
      withStatuses();
      await openClients();
      await fireEvent.press(await chip('Dieta'));
      await fireEvent.changeText(screen.getByLabelText(SEARCH_LABEL), 'cliente a');
      expect(names()).toEqual(['Cliente a']);
      expect(await chip('Check-in pendiente: 2 clientes')).toBeOnTheScreen();

      await fireEvent.press(await chip('Rutina'));
      expect(names()).toEqual([]);
      expect(
        screen.getByText('Ningún cliente coincide. Prueba con otro nombre o quita el filtro.'),
      ).toBeOnTheScreen();
    });

    it('si falla una de las dos lecturas quedan los filtros de la otra; si fallan las dos, ninguno', async () => {
      const read = jest
        .spyOn(dashboardRepository, 'read')
        .mockRejectedValue(new AppError('forbidden'));
      await openClients();
      await chip('Dieta');
      expect(screen.getAllByRole('radio')).toHaveLength(3);
      await screen.unmount();

      withStatuses();
      plans.active.mockRejectedValue(new AppError('forbidden'));
      await openClients();
      await chip(/^Sin registrar/u);
      expect(screen.getAllByRole('radio')).toHaveLength(3);
      await screen.unmount();

      read.mockRejectedValue(new AppError('forbidden'));
      await openClients();
      expect(await screen.findByText('4 clientes')).toBeOnTheScreen();
      expect(screen.queryAllByRole('radio')).toHaveLength(0);
    });

    it('sin clientes no hay filtros', async () => {
      withStatuses();
      clients.list.mockResolvedValue([]);
      await openClients();
      await screen.findByText('0 clientes');
      expect(screen.queryAllByRole('radio')).toHaveLength(0);
    });
  });
});
