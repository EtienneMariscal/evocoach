import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { testRouter } from 'expo-router/testing-library';

import '@/core/i18n';
import { AppError } from '@/core/errors';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useRecoveryStore } from '@/features/auth/hooks/recovery-store';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';
import { clientsRepository } from '@/features/clients/data/clients-repository';
import { dashboardRepository } from '@/features/dashboard/data/dashboard-repository';
import type { DashboardRow } from '@/features/dashboard/domain/dashboard';
import { useToastStore } from '@/features/feedback/hooks/toast-store';
import { invitationsRepository } from '@/features/invitations/data/invitations-repository';
import { onboardingRepository } from '@/features/onboarding/data/onboarding-repository';
import { renderApp } from '@/testing/render-app';
import { mockNativeSettings } from '@/ui/test-utils';

jest.mock('@/features/dashboard/data/dashboard-repository', () => ({
  dashboardRepository: { read: jest.fn() },
}));
jest.mock('@/features/clients/data/clients-repository', () => ({
  CLIENT_LIST_LIMIT: 500,
  clientsRepository: { list: jest.fn(), get: jest.fn() },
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

const dashboard = jest.mocked(dashboardRepository);
const clients = jest.mocked(clientsRepository);
const invitations = jest.mocked(invitationsRepository);
const onboarding = jest.mocked(onboardingRepository);

function row(id: string, overrides: Partial<DashboardRow> = {}): DashboardRow {
  return {
    clientId: `cli-${id}`,
    fullName: `Cliente ${id}`,
    linkStartedAt: '2026-11-01T10:00:00Z',
    lastActivityAt: '2026-12-17T09:00:00Z',
    daysInactive: 0,
    adherence7d: 80,
    adherenceComputedAt: '2026-12-17T08:00:00Z',
    lastCheckinAt: null,
    checkinsToReview: 0,
    checkinsOverdue: 0,
    flags: [],
    ...overrides,
  };
}

/** Cinco clientes ya en el orden de riesgo del servidor: de más a menos urgente. */
const HUGO = row('hugo', {
  fullName: 'Hugo Ruiz',
  daysInactive: 5,
  adherence7d: 40,
  checkinsToReview: 1,
  checkinsOverdue: 2,
  flags: ['inactive', 'low_adherence', 'checkin_overdue', 'checkin_to_review'],
});
const CARLA = row('carla', {
  fullName: 'Carla Gil',
  lastActivityAt: null,
  daysInactive: 4,
  adherence7d: null,
  adherenceComputedAt: null,
  flags: ['inactive'],
});
const DANI = row('dani', {
  fullName: 'Dani Soto',
  daysInactive: 1,
  adherence7d: 45,
  flags: ['low_adherence'],
});
const EVA = row('eva', {
  fullName: 'Eva Mora',
  adherence7d: 90,
  checkinsOverdue: 1,
  flags: ['checkin_overdue'],
});
const SIN_NOMBRE = row('nameless', { fullName: null, adherence7d: 100 });
const ROWS = [HUGO, CARLA, DANI, EVA, SIN_NOMBRE];

/** Abre la pestaña Panel como lo haría un profesional con el alta completa. */
async function openPanel() {
  useSessionStore.getState().applySession(fakeAuthSession('pro-1'));
  onboarding.readState.mockResolvedValue({ completed: true, role: 'professional' });
  await renderApp('/professional');
  await waitFor(() => {
    expect(screen).toHavePathname('/professional');
  });
}

/** Los clientes que pinta la lista, en el orden en que salen. */
function listedClients(): string[] {
  return screen.getAllByTestId(/^dashboard-row-/).map((node) => String(node.props.testID));
}

beforeEach(() => {
  mockNativeSettings();
  dashboard.read.mockReset().mockResolvedValue(ROWS);
  clients.list.mockReset().mockResolvedValue([]);
  clients.get.mockReset().mockResolvedValue(null);
  invitations.list.mockReset().mockResolvedValue([]);
  onboarding.readState.mockReset();
  useSessionStore.setState(LOADING_SESSION);
  useRecoveryStore.setState({ pending: false });
  useToastStore.setState({ toast: null });
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('panel del profesional (T8.3)', () => {
  describe('lista por riesgo', () => {
    it('enseña los clientes en el orden en que los da el servidor, sin reordenarlos', async () => {
      await openPanel();

      await screen.findByTestId('dashboard-row-cli-hugo');

      expect(listedClients()).toEqual([
        'dashboard-row-cli-hugo',
        'dashboard-row-cli-carla',
        'dashboard-row-cli-dani',
        'dashboard-row-cli-eva',
        'dashboard-row-cli-nameless',
      ]);
      expect(dashboard.read).toHaveBeenCalledTimes(1);
      expect(screen.getByText('5 clientes')).toBeOnTheScreen();
    });

    it('cada fila dice su actividad, su adherencia y sus banderas con texto', async () => {
      await openPanel();
      const hugo = within(await screen.findByTestId('dashboard-row-cli-hugo'));

      expect(hugo.getByText('Hugo Ruiz')).toBeOnTheScreen();
      expect(hugo.getByText('Última actividad: hace 5 días')).toBeOnTheScreen();
      expect(screen.getByTestId('dashboard-adherence-cli-hugo')).toHaveTextContent('40 %');
      expect(hugo.getByText('Inactivo')).toBeOnTheScreen();
      expect(hugo.getByText('Adherencia baja')).toBeOnTheScreen();
      expect(hugo.getByText('2 check-ins sin contestar')).toBeOnTheScreen();
      expect(hugo.getByText('1 check-in por revisar')).toBeOnTheScreen();
    });

    it('un cliente que nunca ha registrado nada cuenta los días desde que se vinculó y no tiene adherencia', async () => {
      await openPanel();
      const carla = within(await screen.findByTestId('dashboard-row-cli-carla'));

      expect(carla.getByText('Sin actividad desde que se vinculó, hace 4 días')).toBeOnTheScreen();
      expect(carla.getByText('Sin dato')).toBeOnTheScreen();
      expect(carla.getByText('Inactivo')).toBeOnTheScreen();
      expect(carla.queryByText('Adherencia baja')).toBeNull();
    });

    it('«ayer», «hoy» y un cliente sin nombre se dicen con sus textos', async () => {
      await openPanel();

      expect(
        within(await screen.findByTestId('dashboard-row-cli-dani')).getByText(
          'Última actividad: ayer',
        ),
      ).toBeOnTheScreen();
      const eva = within(screen.getByTestId('dashboard-row-cli-eva'));
      expect(eva.getByText('Activo hoy')).toBeOnTheScreen();
      expect(eva.getByText('1 check-in sin contestar')).toBeOnTheScreen();
      expect(
        within(screen.getByTestId('dashboard-row-cli-nameless')).getByText('Cliente sin nombre'),
      ).toBeOnTheScreen();
    });

    it('un cliente al día no lleva ninguna bandera', async () => {
      await openPanel();
      const nameless = within(await screen.findByTestId('dashboard-row-cli-nameless'));

      for (const flag of ['inactive', 'low_adherence', 'checkin_overdue', 'checkin_to_review']) {
        expect(nameless.queryByTestId(`dashboard-flag-${flag}`)).toBeNull();
      }
    });

    it.each([
      ['inactive', '!'],
      ['low_adherence', '!'],
      ['checkin_overdue', '!'],
      ['checkin_to_review', '•'],
    ])(
      'la bandera «%s» lleva el signo «%s» junto a su texto, y el lector de pantalla no lo lee',
      async (flag, glyph) => {
        await openPanel();
        const hugo = within(await screen.findByTestId('dashboard-row-cli-hugo'));
        const badge = within(hugo.getByTestId(`dashboard-flag-${flag}`));

        // El estado no va solo por color: el signo está, pero oculto, porque el texto de al lado ya dice lo mismo con palabras.
        expect(badge.getByText(glyph, { includeHiddenElements: true })).toBeOnTheScreen();
        expect(badge.queryByText(glyph)).toBeNull();
      },
    );

    it('cada fila es un solo botón con una frase que lo dice todo', async () => {
      await openPanel();
      await screen.findByTestId('dashboard-row-cli-hugo');

      expect(
        screen.getByRole('button', {
          name:
            'Hugo Ruiz. Última actividad: hace 5 días. Adherencia: 40 %. ' +
            'Inactivo. Adherencia baja. 2 check-ins sin contestar. 1 check-in por revisar.',
        }),
      ).toBeOnTheScreen();
      expect(
        screen.getByRole('button', {
          name: 'Cliente sin nombre. Activo hoy. Adherencia: 100 %.',
        }),
      ).toBeOnTheScreen();
      expect(
        screen.getByRole('button', {
          name: 'Carla Gil. Sin actividad desde que se vinculó, hace 4 días. Adherencia: Sin dato. Inactivo.',
        }),
      ).toBeOnTheScreen();
    });

    it('pulsar una fila abre la ficha del cliente', async () => {
      await openPanel();

      await fireEvent.press(await screen.findByTestId('dashboard-row-cli-dani'));

      await waitFor(() => {
        expect(screen).toHavePathname('/professional/client/cli-dani');
      });
    });
  });

  describe('números de arriba', () => {
    it('adherencia media de quien la tiene, clientes inactivos y check-ins sin revisar', async () => {
      await openPanel();
      await screen.findByTestId('dashboard-kpis');

      // (40 + 45 + 90 + 100) / 4 = 68,75: Carla no tiene adherencia y no cuenta como 0 %.
      const adherence = within(screen.getByTestId('dashboard-kpi-adherence'));
      expect(adherence.getByText('Adherencia media')).toBeOnTheScreen();
      expect(adherence.getByText('69 %')).toBeOnTheScreen();
      expect(adherence.getByText('Según 4 clientes con datos')).toBeOnTheScreen();

      const inactive = within(screen.getByTestId('dashboard-kpi-inactive'));
      expect(inactive.getByText('Clientes inactivos')).toBeOnTheScreen();
      expect(inactive.getByText('2')).toBeOnTheScreen();
      expect(inactive.getByText('De 5 clientes')).toBeOnTheScreen();

      const toReview = within(screen.getByTestId('dashboard-kpi-to-review'));
      expect(toReview.getByText('Check-ins sin revisar')).toBeOnTheScreen();
      expect(toReview.getByText('1')).toBeOnTheScreen();
    });

    it('cada cifra es un solo elemento para el lector de pantalla, con su aclaración', async () => {
      await openPanel();
      await screen.findByTestId('dashboard-kpis');

      expect(
        screen.getByLabelText('Adherencia media: 69 %. Según 4 clientes con datos'),
      ).toBeOnTheScreen();
      expect(screen.getByLabelText('Clientes inactivos: 2. De 5 clientes')).toBeOnTheScreen();
      expect(screen.getByLabelText('Check-ins sin revisar: 1')).toBeOnTheScreen();
    });

    it('sin adherencia calculada en ningún cliente no inventa una media', async () => {
      dashboard.read.mockResolvedValue([
        row('a', { adherence7d: null }),
        row('b', { adherence7d: null }),
      ]);
      await openPanel();
      await screen.findByTestId('dashboard-kpis');

      const adherence = within(screen.getByTestId('dashboard-kpi-adherence'));
      expect(adherence.getByText('Sin datos')).toBeOnTheScreen();
      expect(adherence.getByText('Aún no hay adherencia calculada')).toBeOnTheScreen();
    });

    it('con un solo cliente con datos lo dice en singular', async () => {
      dashboard.read.mockResolvedValue([
        row('a', { adherence7d: 30 }),
        row('b', { adherence7d: null }),
      ]);
      await openPanel();
      await screen.findByTestId('dashboard-kpis');

      expect(screen.getByText('Según 1 cliente con datos')).toBeOnTheScreen();
      expect(
        within(screen.getByTestId('dashboard-kpi-adherence')).getByText('30 %'),
      ).toBeOnTheScreen();
    });
  });

  describe('filtros', () => {
    it('cada botón dice cuántos clientes cumple y «Todos» está seleccionado al abrir', async () => {
      await openPanel();
      await screen.findByTestId('dashboard-kpis');

      expect(screen.getByText('Todos (5)')).toBeOnTheScreen();
      expect(screen.getByText('Inactivos (2)')).toBeOnTheScreen();
      expect(screen.getByText('Adherencia baja (2)')).toBeOnTheScreen();
      expect(screen.getByText('Check-ins (2)')).toBeOnTheScreen();
      // El estado no va solo por color: el elegido se anuncia como «seleccionado».
      expect(
        screen.getByRole('button', { name: 'Todos: 5 clientes, filtro seleccionado' }),
      ).toBeOnTheScreen();
      expect(screen.getByRole('button', { name: 'Inactivos: 2 clientes' })).toBeOnTheScreen();
    });

    it('«Inactivos» deja solo a los inactivos, en el mismo orden, y lo cuenta', async () => {
      await openPanel();
      await fireEvent.press(await screen.findByTestId('dashboard-filter-inactive'));

      expect(listedClients()).toEqual(['dashboard-row-cli-hugo', 'dashboard-row-cli-carla']);
      expect(screen.getByText('2 clientes')).toBeOnTheScreen();
      expect(
        screen.getByRole('button', { name: 'Inactivos: 2 clientes, filtro seleccionado' }),
      ).toBeOnTheScreen();
      expect(screen.getByRole('button', { name: 'Todos: 5 clientes' })).toBeOnTheScreen();
      // Los números de arriba son de toda la cartera, no del filtro.
      expect(
        within(screen.getByTestId('dashboard-kpi-inactive')).getByText('De 5 clientes'),
      ).toBeOnTheScreen();
    });

    it('«Adherencia baja» deja a quien tiene esa bandera', async () => {
      await openPanel();
      await fireEvent.press(await screen.findByTestId('dashboard-filter-low_adherence'));

      expect(listedClients()).toEqual(['dashboard-row-cli-hugo', 'dashboard-row-cli-dani']);
    });

    it('«Check-ins» junta los sin contestar y los por revisar', async () => {
      await openPanel();
      await fireEvent.press(await screen.findByTestId('dashboard-filter-checkins'));

      expect(listedClients()).toEqual(['dashboard-row-cli-hugo', 'dashboard-row-cli-eva']);
    });

    it('volver a «Todos» devuelve la lista entera', async () => {
      await openPanel();
      await fireEvent.press(await screen.findByTestId('dashboard-filter-checkins'));
      expect(listedClients()).toHaveLength(2);

      await fireEvent.press(screen.getByTestId('dashboard-filter-all'));

      expect(listedClients()).toHaveLength(5);
      expect(screen.getByText('5 clientes')).toBeOnTheScreen();
    });

    it('un filtro sin clientes lo dice y deja los filtros a mano', async () => {
      dashboard.read.mockResolvedValue([row('a'), row('b')]);
      await openPanel();
      await fireEvent.press(await screen.findByTestId('dashboard-filter-inactive'));

      expect(await screen.findByText('Ningún cliente cumple este filtro.')).toBeOnTheScreen();
      expect(screen.getByText('0 clientes')).toBeOnTheScreen();
      expect(screen.queryAllByTestId(/^dashboard-row-/)).toHaveLength(0);

      await fireEvent.press(screen.getByTestId('dashboard-filter-all'));

      expect(listedClients()).toHaveLength(2);
      expect(screen.queryByText('Ningún cliente cumple este filtro.')).toBeNull();
    });

    it('el filtro elegido se conserva al releer el panel', async () => {
      await openPanel();
      await fireEvent.press(await screen.findByTestId('dashboard-filter-inactive'));
      dashboard.read.mockResolvedValue([CARLA, DANI]);

      const { refreshControl } = screen.getByTestId('dashboard-list').props;
      await act(async () => {
        refreshControl.props.onRefresh();
      });

      await waitFor(() => {
        expect(listedClients()).toEqual(['dashboard-row-cli-carla']);
      });
    });
  });

  describe('sin clientes, cargando y con fallos', () => {
    it('sin clientes lo dice y lleva a invitar al primero, sin números ni filtros', async () => {
      dashboard.read.mockResolvedValue([]);
      await openPanel();

      expect(
        await screen.findByText('Aquí verás cómo va cada cliente en cuanto tengas el primero.'),
      ).toBeOnTheScreen();
      expect(screen.queryByTestId('dashboard-kpis')).toBeNull();
      expect(screen.queryByTestId('dashboard-filter-all')).toBeNull();

      await fireEvent.press(screen.getByRole('button', { name: 'Invitar al primer cliente' }));

      await waitFor(() => {
        expect(screen).toHavePathname('/professional/invitations');
      });
    });

    it('mientras lee, lo dice (y no enseña números)', async () => {
      dashboard.read.mockReturnValue(new Promise(() => undefined));
      await openPanel();

      expect(await screen.findByText('Cargando tu panel…')).toBeOnTheScreen();
      expect(screen.queryByTestId('dashboard-kpis')).toBeNull();
    });

    it('si no se puede leer, dice por qué y «Reintentar» lo vuelve a pedir', async () => {
      dashboard.read.mockRejectedValueOnce(new AppError('forbidden'));
      await openPanel();

      expect(await screen.findByText('No tienes permiso para hacer esto.')).toBeOnTheScreen();
      expect(screen.queryByText('Cargando tu panel…')).toBeNull();
      await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));

      expect(await screen.findByTestId('dashboard-row-cli-hugo')).toBeOnTheScreen();
      expect(dashboard.read).toHaveBeenCalledTimes(2);
      expect(screen.queryByText('No tienes permiso para hacer esto.')).toBeNull();
    });

    it('una respuesta con otra forma se enseña como error desconocido, no como panel vacío', async () => {
      dashboard.read.mockRejectedValueOnce(new AppError('unknown'));
      await openPanel();

      expect(await screen.findByText('Algo ha salido mal. Inténtalo de nuevo.')).toBeOnTheScreen();
      expect(
        screen.queryByText('Aquí verás cómo va cada cliente en cuanto tengas el primero.'),
      ).toBeNull();
    });

    it('un refresco que falla con la lista cargada la deja y avisa con el texto del código', async () => {
      dashboard.read.mockResolvedValueOnce(ROWS);
      dashboard.read.mockRejectedValue(new AppError('forbidden'));
      await openPanel();
      await screen.findByTestId('dashboard-row-cli-hugo');

      // «Tirar para refrescar»: el RefreshControl de la lista (RNTL lo expone en `refreshControl`).
      const { refreshControl } = screen.getByTestId('dashboard-list').props;
      await act(async () => {
        refreshControl.props.onRefresh();
      });

      expect(await screen.findByText('No tienes permiso para hacer esto.')).toBeOnTheScreen();
      expect(
        within(screen.getByTestId('toast')).queryByRole('button', { name: 'Reintentar' }),
      ).toBeNull();
      // La lista (obsoleta) sigue ahí.
      expect(screen.getByTestId('dashboard-row-cli-hugo')).toBeOnTheScreen();
      expect(screen.getByTestId('dashboard-kpis')).toBeOnTheScreen();
    });
  });

  describe('al tirar de la lista', () => {
    it('marca la lectura como en curso mientras dura y deja la lista a la vista', async () => {
      await openPanel();
      await screen.findByTestId('dashboard-row-cli-hugo');
      const refreshing = () =>
        screen.getByTestId('dashboard-list').props.refreshControl.props.refreshing as boolean;
      expect(refreshing()).toBe(false);
      dashboard.read.mockReturnValue(new Promise(() => undefined));

      await act(async () => {
        screen.getByTestId('dashboard-list').props.refreshControl.props.onRefresh();
      });

      await waitFor(() => {
        expect(refreshing()).toBe(true);
      });
      expect(screen.getByTestId('dashboard-row-cli-hugo')).toBeOnTheScreen();
    });
  });

  describe('tope del servidor', () => {
    const many = (count: number) =>
      Array.from({ length: count }, (_, index) => row(String(index).padStart(3, '0')));

    it('con 500 filas avisa de que puede haber más clientes que no entran', async () => {
      dashboard.read.mockResolvedValue(many(500));
      await openPanel();

      expect(await screen.findByText('500 clientes')).toBeOnTheScreen();
      expect(
        screen.getByText(
          'Se muestran los 500 clientes con más riesgo. Si tienes más, el resto no aparece aquí.',
        ),
      ).toBeOnTheScreen();
      // FlashList solo pinta las filas que caben.
      expect(screen.getAllByTestId(/^dashboard-row-/).length).toBeLessThan(500);
    });

    it('con 499 no avisa de nada', async () => {
      dashboard.read.mockResolvedValue(many(499));
      await openPanel();

      expect(await screen.findByText('499 clientes')).toBeOnTheScreen();
      expect(screen.queryByText(/Se muestran los 500 clientes/)).toBeNull();
    });
  });

  describe('se mantiene al día', () => {
    it('vuelve a leer al recuperar el foco la pestaña, no solo al abrir', async () => {
      await openPanel();
      await screen.findByTestId('dashboard-row-cli-hugo');
      expect(dashboard.read).toHaveBeenCalledTimes(1);

      await testRouter.navigate('/professional/clients');
      await waitFor(() => {
        expect(screen.getByTestId('clients-list')).toBeOnTheScreen();
      });
      dashboard.read.mockResolvedValue([EVA]);
      await testRouter.navigate('/professional');

      await waitFor(() => {
        expect(listedClients()).toEqual(['dashboard-row-cli-eva']);
      });
      expect(dashboard.read).toHaveBeenCalledTimes(2);
    });
  });
});
