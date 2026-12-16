import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { testRouter } from 'expo-router/testing-library';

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
import { useToastStore } from '@/features/feedback/hooks/toast-store';
import { onboardingRepository } from '@/features/onboarding/data/onboarding-repository';
import { plansRepository } from '@/features/plans/data/plans-repository';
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
jest.mock('@/features/plans/data/plans-repository', () => ({
  plansRepository: { list: jest.fn(), create: jest.fn() },
}));
jest.mock('@/features/tracking/data/body-measurements-repository', () => ({
  bodyMeasurementsRepository: { weightHistory: jest.fn(), measurementHistory: jest.fn() },
}));
jest.mock('@/features/workouts/data/workout-sessions-repository', () => ({
  workoutSessionsRepository: { history: jest.fn() },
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
    expect(
      screen.getByText('En las otras pestañas verás sus planes, su seguimiento y sus check-ins.'),
    ).toBeOnTheScreen();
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

describe('abrir la ficha desde la lista de clientes (T4.6)', () => {
  it('tocar la fila abre la ficha de ese cliente, y «Desvincular» no la abre', async () => {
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
