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
import { checkinAssignmentRepository } from '@/features/checkins/data/assignment-repository';
import { checkinRecordsRepository } from '@/features/checkins/data/checkin-records-repository';
import { clientsRepository } from '@/features/clients/data/clients-repository';
import type { ClientSummary } from '@/features/clients/domain/client-list';
import { dashboardRepository } from '@/features/dashboard/data/dashboard-repository';
import type { DashboardRow } from '@/features/dashboard/domain/dashboard';
import { useToastStore } from '@/features/feedback/hooks/toast-store';
import { linksRepository } from '@/features/links/data/links-repository';
import { onboardingRepository } from '@/features/onboarding/data/onboarding-repository';
import { plansRepository } from '@/features/plans/data/plans-repository';
import type { PlanSummary } from '@/features/plans/domain/plan';
import { bodyMeasurementsRepository } from '@/features/tracking/data/body-measurements-repository';
import { workoutSessionsRepository } from '@/features/workouts/data/workout-sessions-repository';
import { renderApp } from '@/testing/render-app';
import { mockNativeSettings } from '@/ui/test-utils';

jest.mock('@/features/clients/data/clients-repository', () => ({
  CLIENT_LIST_LIMIT: 500,
  clientsRepository: { list: jest.fn(), get: jest.fn() },
}));
jest.mock('@/features/checkins/data/assignment-repository', () => ({
  checkinAssignmentRepository: { read: jest.fn(), assign: jest.fn(), clear: jest.fn() },
}));
jest.mock('@/features/checkins/data/checkin-records-repository', () => ({
  checkinRecordsRepository: { forClient: jest.fn() },
}));
jest.mock('@/features/dashboard/data/dashboard-repository', () => ({
  dashboardRepository: { read: jest.fn() },
}));
jest.mock('@/features/plans/data/plans-repository', () => ({
  plansRepository: { list: jest.fn(), create: jest.fn() },
}));
jest.mock('@/features/tracking/data/body-measurements-repository', () => ({
  bodyMeasurementsRepository: { weightHistory: jest.fn(), measurementHistory: jest.fn() },
}));
jest.mock('@/features/workouts/data/workout-sessions-repository', () => ({
  workoutSessionsRepository: { history: jest.fn() },
}));
jest.mock('@/features/links/data/links-repository', () => ({
  linksRepository: { myProfessional: jest.fn(), redeem: jest.fn(), endLink: jest.fn() },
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
const onboarding = jest.mocked(onboardingRepository);
const plans = jest.mocked(plansRepository);
const assignments = jest.mocked(checkinAssignmentRepository);
const records = jest.mocked(checkinRecordsRepository);
const body = jest.mocked(bodyMeasurementsRepository);
const sessions = jest.mocked(workoutSessionsRepository);
const dashboard = jest.mocked(dashboardRepository);
const links = jest.mocked(linksRepository);

const STARTED_AT = '2026-12-01T10:00:00Z';
const ANA: ClientSummary = {
  linkId: 'link-1',
  clientId: 'cli-1',
  fullName: 'Ana Pérez',
  startedAt: STARTED_AT,
};

/** Abre la zona del profesional con el alta completa y va a la ficha del cliente. */
async function openClient(clientId = 'cli-1') {
  useSessionStore.getState().applySession(fakeAuthSession('pro-1'));
  onboarding.readState.mockResolvedValue({ completed: true, role: 'professional' });
  await renderApp('/professional');
  await waitFor(() => {
    expect(screen).toHavePathname('/professional');
  });
  // Un enlace en frío a una ruta de la zona pierde el destino (ADR 0017): se entra primero y se navega después.
  await testRouter.navigate(`/professional/client/${clientId}`);
}

beforeEach(() => {
  mockNativeSettings();
  clients.list.mockReset().mockResolvedValue([ANA]);
  clients.get.mockReset().mockResolvedValue(ANA);
  plans.list.mockReset().mockResolvedValue([]);
  assignments.read.mockReset().mockResolvedValue(null);
  records.forClient.mockReset().mockResolvedValue([]);
  body.weightHistory.mockReset().mockResolvedValue([]);
  body.measurementHistory.mockReset().mockResolvedValue([]);
  sessions.history.mockReset().mockResolvedValue([]);
  dashboard.read.mockReset().mockResolvedValue([]);
  links.endLink.mockReset().mockResolvedValue(undefined);
  onboarding.readState.mockReset();
  useSessionStore.setState(LOADING_SESSION);
  useRecoveryStore.setState({ pending: false });
  useToastStore.setState({ toast: null });
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('ficha del cliente (T4.6)', () => {
  it('lee al cliente por el id de su cuenta (el de la ruta) y abre en Resumen', async () => {
    await openClient('cli-1');

    expect(await screen.findByTestId('client-panel-summary')).toBeOnTheScreen();
    expect(clients.get).toHaveBeenCalledWith('cli-1');
    expect(screen.getByText('Ana Pérez')).toBeOnTheScreen();
    expect(screen.getByText(`Cliente desde el ${formatLongDate(STARTED_AT)}`)).toBeOnTheScreen();
  });

  it('un cliente sin nombre se enseña con el texto de relleno', async () => {
    clients.get.mockResolvedValue({ ...ANA, fullName: null });

    await openClient();

    expect(await screen.findByText('Cliente sin nombre')).toBeOnTheScreen();
  });

  it('las cuatro pestañas están, y la activa lo dice con texto (no solo con color)', async () => {
    await openClient();
    await screen.findByTestId('client-panel-summary');

    expect(screen.getByRole('button', { name: 'Resumen, pestaña seleccionada' })).toBeOnTheScreen();
    for (const name of ['Planes', 'Seguimiento', 'Check-ins']) {
      expect(screen.getByRole('button', { name })).toBeOnTheScreen();
    }
  });

  it('navega entre pestañas: cada una enseña lo suyo y se puede volver al Resumen', async () => {
    await openClient();
    await screen.findByTestId('client-panel-summary');

    await fireEvent.press(screen.getByTestId('client-tab-plans'));
    expect(await screen.findByTestId('plans-panel')).toBeOnTheScreen();
    expect(plans.list).toHaveBeenCalledWith('cli-1');
    expect(screen.queryByTestId('client-panel-summary')).toBeNull();
    expect(screen.getByRole('button', { name: 'Planes, pestaña seleccionada' })).toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId('client-tab-tracking'));
    expect(await screen.findByTestId('client-panel-tracking')).toBeOnTheScreen();
    expect(screen.queryByTestId('plans-panel')).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Seguimiento, pestaña seleccionada' }),
    ).toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId('client-tab-checkins'));
    expect(await screen.findByTestId('checkin-assignment-card')).toBeOnTheScreen();
    expect(assignments.read).toHaveBeenCalledWith('cli-1');
    expect(
      await screen.findByText('Ana Pérez aún no ha enviado ningún check-in.'),
    ).toBeOnTheScreen();
    expect(records.forClient).toHaveBeenCalledWith('cli-1');

    await fireEvent.press(screen.getByTestId('client-tab-summary'));
    expect(await screen.findByTestId('client-panel-summary')).toBeOnTheScreen();
  });

  it('un cliente que no existe, que ya no es suyo o es de otro profesional lo dice, sin pestañas', async () => {
    clients.get.mockResolvedValue(null);

    await openClient('ajeno');

    expect(
      await screen.findByText('Este cliente no existe o ya no es tu cliente.'),
    ).toBeOnTheScreen();
    expect(screen.queryByTestId('client-tab-plans')).toBeNull();
  });

  it('mientras carga lo dice', async () => {
    clients.get.mockReturnValue(new Promise(() => undefined));

    await openClient();

    expect(await screen.findByText('Cargando al cliente…')).toBeOnTheScreen();
  });

  it('si no se puede leer, dice por qué y «Reintentar» lo vuelve a pedir', async () => {
    clients.get.mockRejectedValueOnce(new AppError('forbidden'));

    await openClient();

    expect(await screen.findByText('No tienes permiso para hacer esto.')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByTestId('client-panel-summary')).toBeOnTheScreen();
    expect(clients.get).toHaveBeenCalledTimes(2);
  });
});

describe('resumen de la ficha', () => {
  const ROW: DashboardRow = {
    clientId: 'cli-1',
    fullName: 'Ana Pérez',
    linkStartedAt: STARTED_AT,
    lastActivityAt: '2026-12-24T10:00:00Z',
    daysInactive: 2,
    adherence7d: 40,
    adherenceComputedAt: '2026-12-26T00:07:00Z',
    lastCheckinAt: '2026-12-18T10:00:00Z',
    checkinsToReview: 1,
    checkinsOverdue: 0,
    flags: ['low_adherence', 'checkin_to_review'],
  };
  const planOf = (id: string, overrides: Partial<PlanSummary> = {}): PlanSummary => ({
    id,
    kind: 'diet',
    name: `Plan ${id}`,
    status: 'active',
    clientId: 'cli-1',
    updatedAt: '2026-12-03T10:00:00Z',
    ...overrides,
  });
  const status = async () => within(await screen.findByTestId('client-status'));

  it('enseña lo de SU fila del Panel: adherencia, última actividad, último check-in y avisos', async () => {
    dashboard.read.mockResolvedValue([
      { ...ROW, clientId: 'cli-9', adherence7d: 99, daysInactive: 0, flags: [] },
      ROW,
    ]);
    await openClient();

    await (await status()).findByText('40 %');
    const card = await status();
    expect(card.getByTestId('client-status-adherence').props.accessibilityLabel).toBe(
      'Adherencia: 40 %. De los últimos 7 días, sin contar hoy',
    );
    expect(card.getByText('Última actividad: hace 2 días')).toBeOnTheScreen();
    expect(
      card.getByText(`Último check-in: ${formatLongDate('2026-12-18T10:00:00Z')}`),
    ).toBeOnTheScreen();
    expect(card.getByText('Adherencia baja')).toBeOnTheScreen();
    expect(card.getByText('1 check-in por revisar')).toBeOnTheScreen();
    expect(card.queryByText('99 %')).toBeNull();
  });

  it('la cabecera lleva su adherencia en un anillo con nombre, en todas las pestañas', async () => {
    dashboard.read.mockResolvedValue([ROW]);
    await openClient();

    expect((await screen.findByTestId('client-adherence-ring')).props.accessibilityLabel).toBe(
      'Adherencia: 40 %',
    );
    await fireEvent.press(screen.getByTestId('client-tab-tracking'));
    expect(await screen.findByTestId('client-panel-tracking')).toBeOnTheScreen();
    expect(screen.getByTestId('client-adherence-ring')).toBeOnTheScreen();
  });

  it('sin adherencia ni check-ins lo dice, sin inventar un 0 %', async () => {
    dashboard.read.mockResolvedValue([
      { ...ROW, adherence7d: null, lastCheckinAt: null, lastActivityAt: null, flags: [] },
    ]);
    await openClient();

    await (await status()).findByText('Sin dato');
    const card = await status();
    expect(screen.queryByTestId('client-adherence-ring')).toBeNull();
    expect(card.getByText('Aún no ha enviado ningún check-in')).toBeOnTheScreen();
    expect(card.getByText('Sin actividad desde que se vinculó, hace 2 días')).toBeOnTheScreen();
    expect(card.queryByTestId(/^dashboard-flag-/)).toBeNull();
  });

  it('un cliente que no entra en la lista del Panel no enseña una tarjeta vacía', async () => {
    dashboard.read.mockResolvedValue([{ ...ROW, clientId: 'cli-9' }]);
    await openClient();

    expect(await screen.findByTestId('current-plan-diet')).toBeOnTheScreen();
    await waitFor(() => {
      expect(screen.queryByTestId('client-status')).toBeNull();
    });
  });

  it('mientras carga lo dice, y si falla explica por qué y «Reintentar» lo vuelve a pedir', async () => {
    let fail: (error: Error) => void = () => undefined;
    dashboard.read.mockReturnValue(
      new Promise((_, reject) => {
        fail = reject;
      }),
    );
    await openClient();
    expect((await status()).getByText('Cargando cómo va…')).toBeOnTheScreen();

    fail(new AppError('forbidden'));
    expect(
      await (await status()).findByText('No tienes permiso para hacer esto.'),
    ).toBeOnTheScreen();
    dashboard.read.mockResolvedValue([ROW]);
    await fireEvent.press(screen.getByTestId('client-status-retry'));

    expect(await (await status()).findByText('40 %')).toBeOnTheScreen();
  });

  it('enseña la dieta y la rutina vigentes, y pulsar una la abre', async () => {
    plans.list.mockResolvedValue([
      planOf('b', { status: 'draft', name: 'Borrador' }),
      planOf('d', { name: 'Definición' }),
      planOf('r', { kind: 'routine', name: 'Fuerza' }),
      planOf('x', { kind: 'routine', status: 'archived', name: 'Antigua' }),
    ]);
    await openClient();

    expect(await screen.findByTestId('current-plan-diet')).toHaveTextContent('DefiniciónDieta');
    expect(screen.getByTestId('current-plan-routine')).toHaveTextContent('FuerzaRutina');
    expect(screen.queryByText('Borrador')).toBeNull();
    expect(screen.queryByText('Antigua')).toBeNull();
    await fireEvent.press(screen.getByTestId('current-plan-routine'));
    await waitFor(() => {
      expect(screen).toHavePathname('/professional/plan/r');
    });
  });

  it('si no tiene plan vigente de un tipo lo dice, y no se puede pulsar', async () => {
    plans.list.mockResolvedValue([planOf('b', { status: 'draft' })]);
    await openClient();

    expect(await screen.findByTestId('current-plan-diet')).toHaveTextContent('Sin dieta vigente.');
    expect(screen.getByTestId('current-plan-routine')).toHaveTextContent('Sin rutina vigente.');
    expect(screen.queryByRole('button', { name: /vigente/ })).toBeNull();
  });

  it('si no se pueden leer los planes lo dice y deja reintentar, sin tapar el resto', async () => {
    plans.list.mockRejectedValueOnce(new AppError('forbidden'));
    dashboard.read.mockResolvedValue([ROW]);
    await openClient();

    const retry = await screen.findByTestId('current-plans-retry');
    expect(await (await status()).findByText('40 %')).toBeOnTheScreen();
    await fireEvent.press(retry);

    expect(await screen.findByTestId('current-plan-diet')).toBeOnTheScreen();
  });
});

describe('abrir la ficha desde la lista de clientes (T4.6)', () => {
  it('tocar la fila abre la ficha de ese cliente', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('pro-1'));
    onboarding.readState.mockResolvedValue({ completed: true, role: 'professional' });
    await renderApp('/professional');
    await waitFor(() => {
      expect(screen).toHavePathname('/professional');
    });
    await testRouter.navigate('/professional/clients');

    const row = await screen.findByRole('button', { name: /Ana Pérez, Cliente desde/ });
    expect(row.props.accessibilityHint).toBe('Abre la ficha del cliente.');
    await fireEvent.press(row);

    await waitFor(() => {
      expect(screen).toHavePathname('/professional/client/cli-1');
    });
    expect(await screen.findByTestId('client-panel-summary')).toBeOnTheScreen();
  });
});

describe('desvincular desde la ficha (T3.5, ADR 0106)', () => {
  const unlinkButton = () => screen.findByRole('button', { name: 'Desvincular a Ana Pérez' });

  /** Abre la ficha desde Clientes, pulsa «Desvincular» y devuelve la confirmación, sin aceptarla. */
  async function askToUnlink() {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    useSessionStore.getState().applySession(fakeAuthSession('pro-1'));
    onboarding.readState.mockResolvedValue({ completed: true, role: 'professional' });
    await renderApp('/professional');
    await waitFor(() => {
      expect(screen).toHavePathname('/professional');
    });
    await testRouter.navigate('/professional/clients');
    await fireEvent.press(await screen.findByRole('button', { name: /Ana Pérez, Cliente desde/ }));
    await fireEvent.press(await unlinkButton());
    const buttons = (alert.mock.calls[0]?.[2] ?? []) as {
      text: string;
      style?: string;
      onPress?: () => void;
    }[];
    return {
      alert,
      buttons,
      accept: () =>
        act(async () => {
          buttons.find((button) => button.style === 'destructive')?.onPress?.();
        }),
    };
  }

  it('pide confirmación diciendo qué pasa, sin terminar nada todavía', async () => {
    const { alert, buttons } = await askToUnlink();

    expect(alert).toHaveBeenCalledTimes(1);
    expect(alert.mock.calls[0]?.[0]).toBe('¿Desvincular a Ana Pérez?');
    expect(alert.mock.calls[0]?.[1]).toBe(
      'Dejarás de ver sus datos al instante y sus planes activos se archivarán. Para volver a trabajar con esta persona tendrá que canjear una invitación nueva.',
    );
    const cancel = buttons.find((button) => button.style === 'cancel');
    expect(cancel?.text).toBe('Cancelar');
    expect(cancel?.onPress).toBeUndefined();
    expect(links.endLink).not.toHaveBeenCalled();
  });

  it('al confirmar termina el vínculo, vuelve a la lista sin ese cliente y no enseña ningún fallo', async () => {
    const { accept } = await askToUnlink();
    let finish: () => void = () => undefined;
    links.endLink.mockReturnValue(
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
    );
    await accept();
    await waitFor(async () => {
      expect(await unlinkButton()).toBeBusy();
    });
    clients.list.mockResolvedValue([]);
    clients.get.mockResolvedValue(null);

    await act(async () => {
      finish();
    });

    await waitFor(() => {
      expect(screen).toHavePathname('/professional/clients');
    });
    expect(links.endLink).toHaveBeenCalledTimes(1);
    expect(links.endLink).toHaveBeenCalledWith('link-1');
    expect(await screen.findByText('0 clientes')).toBeOnTheScreen();
    expect(screen.queryByText('Este cliente no existe o ya no es tu cliente.')).toBeNull();
  });

  it('un fallo pasajero deja la ficha, avisa con «Reintentar» y repite sin volver a preguntar', async () => {
    const { accept, alert } = await askToUnlink();
    links.endLink.mockRejectedValueOnce(new AppError('network'));
    await accept();

    expect(
      await screen.findByText('No hay conexión. Comprueba tu red e inténtalo de nuevo.'),
    ).toBeOnTheScreen();
    expect(screen).toHavePathname('/professional/client/cli-1');
    await fireEvent.press(
      within(screen.getByTestId('toast')).getByRole('button', { name: 'Reintentar' }),
    );

    await waitFor(() => {
      expect(screen).toHavePathname('/professional/clients');
    });
    expect(links.endLink).toHaveBeenCalledTimes(2);
    expect(alert).toHaveBeenCalledTimes(1);
  });

  it('un fallo definitivo avisa sin «Reintentar», y si ya no era su cliente lo dice', async () => {
    const { accept } = await askToUnlink();
    links.endLink.mockRejectedValue(new AppError('forbidden'));
    clients.get.mockResolvedValue(null);
    await accept();

    expect(await screen.findByText('No tienes permiso para hacer esto.')).toBeOnTheScreen();
    expect(
      within(screen.getByTestId('toast')).queryByRole('button', { name: 'Reintentar' }),
    ).toBeNull();
    expect(
      await screen.findByText('Este cliente no existe o ya no es tu cliente.'),
    ).toBeOnTheScreen();
  });
});
