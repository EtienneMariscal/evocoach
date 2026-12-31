import { onlineManager } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { testRouter } from 'expo-router/testing-library';

import '@/core/i18n';
// Se cargan aquí para que la primera prueba que abra el seguimiento no pase de los 5 s con la caché de Jest fría.
import '@/features/tracking';
import '@/features/workouts';
import { AppError } from '@/core/errors';
import accessTexts from '@/core/i18n/locales/es/access.json';
import errorsTexts from '@/core/i18n/locales/es/errors.json';
import { logger } from '@/core/logging';
import { formatLongDate, formatTime } from '@/core/utils/format-date';
import { accessRepository } from '@/features/access/data/access-repository';
import { ACCESS_LIST_LIMIT, type AccessRecord } from '@/features/access/domain/access';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';
import { checkinRecordsRepository } from '@/features/checkins/data/checkin-records-repository';
import type { CheckinDetail } from '@/features/checkins/domain/records';
import { clientsRepository } from '@/features/clients/data/clients-repository';
import { useToastStore } from '@/features/feedback/hooks/toast-store';
import { linksRepository } from '@/features/links/data/links-repository';
import { onboardingRepository } from '@/features/onboarding/data/onboarding-repository';
import { todayRepository } from '@/features/today/data/today-repository';
import { routineRepository } from '@/features/workouts/data/routine-repository';
import { renderApp } from '@/testing/render-app';
import { mockNativeSettings } from '@/ui/test-utils';

jest.mock('@/features/access/data/access-repository', () => ({
  accessRepository: { list: jest.fn(), log: jest.fn() },
}));
jest.mock('@/features/onboarding/data/onboarding-repository', () => ({
  onboardingRepository: { readState: jest.fn() },
}));
jest.mock('@/features/clients/data/clients-repository', () => ({
  CLIENT_LIST_LIMIT: 500,
  clientsRepository: { list: jest.fn(), get: jest.fn() },
}));
jest.mock('@/features/checkins/data/checkin-records-repository', () => ({
  checkinRecordsRepository: {
    inbox: jest.fn(),
    forClient: jest.fn(),
    read: jest.fn(),
    review: jest.fn(),
  },
}));
jest.mock('@/features/plans/data/plans-repository', () => ({
  plansRepository: { list: () => Promise.resolve([]), create: jest.fn() },
}));
jest.mock('@/features/tracking/data/body-measurements-repository', () => ({
  WEIGHT_HISTORY_LIMIT: 400,
  bodyMeasurementsRepository: {
    weightHistory: () => Promise.resolve([]),
    measurementHistory: () => Promise.resolve([]),
    recentMeasurements: () => Promise.resolve([]),
  },
}));
jest.mock('@/features/workouts/data/workout-sessions-repository', () => ({
  workoutSessionsRepository: {
    history: () => Promise.resolve([]),
    completedDays: () => Promise.resolve([]),
  },
}));
jest.mock('@/features/links/data/links-repository', () => ({
  linksRepository: { myProfessional: jest.fn(), redeem: jest.fn(), endLink: jest.fn() },
}));
jest.mock('@/features/today/data/today-repository', () => ({
  todayRepository: { activeDiet: jest.fn() },
}));
jest.mock('@/features/today/data/meal-completions-repository', () => ({
  mealCompletionsRepository: { forPeriod: () => Promise.resolve([]) },
}));
jest.mock('@/features/workouts/data/routine-repository', () => ({
  routineRepository: { activeRoutine: jest.fn() },
}));

const access = jest.mocked(accessRepository);
const clients = jest.mocked(clientsRepository);
const checkins = jest.mocked(checkinRecordsRepository);
const onboarding = jest.mocked(onboardingRepository);

const ANA = {
  linkId: 'link-1',
  clientId: 'cli-1',
  fullName: 'Ana Pérez',
  startedAt: '2026-12-01T10:00:00Z',
};
const CHECKIN: CheckinDetail = {
  id: 'c-1',
  clientId: 'cli-1',
  clientName: 'Ana Pérez',
  dueOn: '2026-12-07',
  status: 'submitted',
  submittedAt: '2026-12-08T10:00:00Z',
  reviewedAt: null,
  feedback: null,
  answers: [],
};
const AT = '2026-12-26T10:05:00Z';
const record = (id: number, overrides: Partial<AccessRecord> = {}): AccessRecord => ({
  id,
  at: AT,
  kind: 'view_client',
  actorName: 'Luis Gil',
  ...overrides,
});

async function openZone(role: 'professional' | 'client') {
  useSessionStore.getState().applySession(fakeAuthSession('u-1'));
  onboarding.readState.mockResolvedValue({ completed: true, role, deletesAt: null });
  await renderApp(`/${role}`);
  await waitFor(() => {
    expect(screen).toHavePathname(`/${role}`);
  });
}
async function openRoute(path: string) {
  await openZone(path.startsWith('/client') ? 'client' : 'professional');
  await testRouter.navigate(path);
}
const logged = () =>
  access.log.mock.calls.map(([{ action, clientId, checkinId }]) =>
    [action, clientId, checkinId].filter((part) => part !== undefined).join(' '),
  );
/** Abre la ficha y se queda sin red justo antes de que lleguen los datos del cliente. */
async function openClientAsNetworkDrops() {
  let arrive: () => void = () => undefined;
  clients.get.mockReturnValue(
    new Promise((resolve) => {
      arrive = () => {
        resolve(ANA);
      };
    }),
  );
  await openRoute('/professional/client/cli-1');
  await waitFor(() => {
    expect(clients.get).toHaveBeenCalled();
  });
  await act(() => {
    onlineManager.setOnline(false);
    arrive();
  });
  await screen.findByTestId('client-panel-summary');
  await settle();
}
/** Deja pasar lo que esté en marcha, sin adelantar los reintentos. */
const settle = () => act(() => jest.advanceTimersByTimeAsync(50));

beforeEach(() => {
  mockNativeSettings();
  access.list.mockReset().mockResolvedValue([]);
  access.log.mockReset().mockResolvedValue(undefined);
  clients.list.mockReset().mockResolvedValue([ANA]);
  clients.get.mockReset().mockResolvedValue(ANA);
  checkins.inbox.mockReset().mockResolvedValue([]);
  checkins.forClient.mockReset().mockResolvedValue([]);
  checkins.read.mockReset().mockResolvedValue(CHECKIN);
  onboarding.readState.mockReset();
  jest.mocked(linksRepository).myProfessional.mockReset().mockResolvedValue(null);
  jest.mocked(todayRepository).activeDiet.mockReset().mockResolvedValue(null);
  jest.mocked(routineRepository).activeRoutine.mockReset().mockResolvedValue(null);
  useSessionStore.setState(LOADING_SESSION);
  useToastStore.setState({ toast: null });
});

afterEach(() => {
  onlineManager.setOnline(true);
  jest.restoreAllMocks();
});

describe('el cliente ve quién ha abierto sus datos (T9.7)', () => {
  it('entra desde Privacidad', async () => {
    await openRoute('/client/privacy');

    await fireEvent.press(await screen.findByTestId('access-log-open'));

    await waitFor(() => {
      expect(screen).toHavePathname('/client/access-log');
    });
    expect(await screen.findByTestId('access-log-empty')).toHaveTextContent(accessTexts.empty);
  });

  it('un profesional no tiene esa entrada', async () => {
    await openRoute('/professional/privacy');

    expect(await screen.findByTestId('data-export-card')).toBeOnTheScreen();
    expect(screen.queryByTestId('access-log-card')).toBeNull();
  });

  it('cada acceso dice qué, quién y cuándo, en el orden del servidor', async () => {
    access.list.mockResolvedValue([
      record(9),
      record(8, { kind: 'view_measurements' }),
      record(7, { kind: 'view_checkin' }),
      record(6, { kind: 'view_photo', actorName: null }),
      record(5, { kind: 'other' }),
    ]);
    await openRoute('/client/access-log');

    const when = `${formatLongDate(AT)}, ${formatTime(AT)}`;
    const rows = await screen.findAllByTestId(/^access-\d+$/);
    expect(rows.map((row) => row.props['testID'])).toEqual([
      'access-9',
      'access-8',
      'access-7',
      'access-6',
      'access-5',
    ]);
    const shows = (id: number, title: string, name: string) => {
      const row = within(screen.getByTestId(`access-${id}`));
      expect(row.getByText(title)).toBeOnTheScreen();
      expect(row.getByText(`${name} · ${when}`)).toBeOnTheScreen();
    };
    shows(9, accessTexts.kinds.view_client, 'Luis Gil');
    shows(8, accessTexts.kinds.view_measurements, 'Luis Gil');
    shows(7, accessTexts.kinds.view_checkin, 'Luis Gil');
    shows(6, accessTexts.kinds.view_photo, accessTexts.deletedActor);
    shows(5, accessTexts.kinds.other, 'Luis Gil');
    expect(screen.queryByTestId('access-log-limit')).toBeNull();
    expect(screen.queryByTestId('access-log-empty')).toBeNull();
  });

  it('dice qué se anota y qué no', async () => {
    await openRoute('/client/access-log');

    expect(await screen.findByText(accessTexts.description)).toBeOnTheScreen();
    expect(screen.getByText(accessTexts.notLogged)).toBeOnTheScreen();
  });

  it('con la lista llena avisa de que hay más y dónde están', async () => {
    access.list.mockResolvedValue(
      Array.from({ length: ACCESS_LIST_LIMIT }, (_, index) => record(index)),
    );
    await openRoute('/client/access-log');

    expect(await screen.findByTestId('access-log-limit')).toHaveTextContent(
      accessTexts.limit.replace('{{count}}', String(ACCESS_LIST_LIMIT)),
    );
  });

  it('si no se puede leer lo dice, y «Reintentar» la vuelve a pedir', async () => {
    access.list.mockRejectedValueOnce(new AppError('server'));
    await openRoute('/client/access-log');

    expect(await screen.findByText(errorsTexts.server)).toBeOnTheScreen();
    expect(screen.queryByTestId('access-log-empty')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: accessTexts.retry }));

    expect(await screen.findByTestId('access-log-empty')).toBeOnTheScreen();
  });
});

describe('se anota lo que abre el profesional', () => {
  it('la ficha y el seguimiento al abrirla (el resumen ya lo enseña), y otra vez al entrar en «Progreso»', async () => {
    await openRoute('/professional/client/cli-1');
    await screen.findByTestId('client-panel-summary');
    await settle();
    const opened = ['view_client cli-1', 'view_measurements cli-1'];
    expect(logged()).toEqual(opened);

    await fireEvent.press(screen.getByTestId('client-tab-plans'));
    await fireEvent.press(screen.getByTestId('client-tab-checkins'));
    await settle();
    expect(logged()).toEqual(opened);

    await fireEvent.press(screen.getByTestId('client-tab-tracking'));
    await screen.findByTestId('client-panel-tracking');
    await settle();
    expect(logged()).toEqual([...opened, 'view_measurements cli-1']);
  });

  it('un check-in, con cuál es; y de nuevo al volver a él', async () => {
    await openRoute('/professional/checkin/c-1');
    await screen.findByTestId('checkin-review');
    await settle();
    expect(logged()).toEqual(['view_checkin cli-1 c-1']);

    await testRouter.push('/professional/invitations');
    await settle();
    expect(logged()).toHaveLength(1);
    await testRouter.back();
    await settle();
    expect(logged()).toEqual(['view_checkin cli-1 c-1', 'view_checkin cli-1 c-1']);
  });

  it.each(['/professional/client/cli-9', '/professional/checkin/c-9'])(
    'nada si no hay nada que ver: %s',
    async (path) => {
      clients.get.mockResolvedValue(null);
      checkins.read.mockResolvedValue(null);
      await openRoute(path);
      await waitFor(() => {
        expect(path.includes('checkin') ? checkins.read : clients.get).toHaveBeenCalled();
      });
      await settle();

      expect(access.log).not.toHaveBeenCalled();
    },
  );

  it('nada por ver el panel, la lista de clientes o la bandeja', async () => {
    await openRoute('/professional/clients');
    await screen.findByText('Ana Pérez');
    await testRouter.navigate('/professional/checkins');
    await settle();

    expect(access.log).not.toHaveBeenCalled();
  });

  it('un rechazo no estorba: la ficha sigue, sin aviso, y queda registrado sin datos', async () => {
    const warn = jest.spyOn(logger, 'warn').mockImplementation(() => undefined);
    const error = new AppError('forbidden');
    access.log.mockRejectedValue(error);
    await openRoute('/professional/client/cli-1');
    await screen.findByTestId('client-panel-summary');
    await settle();

    expect(access.log).toHaveBeenCalledTimes(2);
    expect(warn.mock.calls).toEqual([
      ['access.log_failed', error],
      ['access.log_failed', error],
    ]);
    expect(useToastStore.getState().toast).toBeNull();
    expect(screen.getByTestId('client-panel-summary')).toBeOnTheScreen();
  });

  it('un fallo pasajero se reintenta', async () => {
    const warn = jest.spyOn(logger, 'warn').mockImplementation(() => undefined);
    access.log.mockRejectedValueOnce(new AppError('server'));
    await openRoute('/professional/client/cli-1');
    await screen.findByTestId('client-panel-summary');
    await settle();
    expect(logged()).toHaveLength(2);
    const failed = logged()[0];

    await act(() => jest.advanceTimersByTimeAsync(2000));

    expect(logged()).toHaveLength(3);
    expect(logged()[2]).toBe(failed);
    expect(warn).not.toHaveBeenCalled();
  });

  it('sin red espera y se manda al volver', async () => {
    await openClientAsNetworkDrops();
    expect(access.log).not.toHaveBeenCalled();

    await act(async () => {
      onlineManager.setOnline(true);
      await jest.advanceTimersByTimeAsync(50);
    });

    expect(logged().sort()).toEqual(['view_client cli-1', 'view_measurements cli-1']);
  });

  it('si mientras esperaba entró otra cuenta, no se manda a su nombre', async () => {
    await openClientAsNetworkDrops();

    await act(async () => {
      useSessionStore.getState().applySession(fakeAuthSession('u-2'));
      onlineManager.setOnline(true);
      await jest.advanceTimersByTimeAsync(50);
    });

    expect(access.log).not.toHaveBeenCalled();
  });
});
