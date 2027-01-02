import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { testRouter } from 'expo-router/testing-library';

import '@/core/i18n';
// Se cargan aquí para que la primera prueba que abra la ficha no pase de los 5 s con la caché de Jest fría.
import '@/features/tracking';
import '@/features/workouts';
import { AppError } from '@/core/errors';
import errorsTexts from '@/core/i18n/locales/es/errors.json';
import texts from '@/core/i18n/locales/es/reports.json';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';
import { clientsRepository } from '@/features/clients/data/clients-repository';
import { useToastStore } from '@/features/feedback/hooks/toast-store';
import { linksRepository } from '@/features/links/data/links-repository';
import { onboardingRepository } from '@/features/onboarding/data/onboarding-repository';
import { reportsRepository } from '@/features/reports/data/reports-repository';
import { todayRepository } from '@/features/today/data/today-repository';
import { routineRepository } from '@/features/workouts/data/routine-repository';
import { renderApp } from '@/testing/render-app';
import { mockNativeSettings } from '@/ui/test-utils';

jest.mock('@/features/reports/data/reports-repository', () => ({
  reportsRepository: { send: jest.fn() },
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
    inbox: () => Promise.resolve([]),
    forClient: () => Promise.resolve([]),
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

const reports = jest.mocked(reportsRepository);
const onboarding = jest.mocked(onboardingRepository);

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
  await screen.findByTestId('report-send');
}
const choose = (reason: keyof typeof texts.reasons) =>
  fireEvent.press(screen.getByRole('radio', { name: texts.reasons[reason] }));
const write = (text: string) => fireEvent.changeText(screen.getByTestId('report-details'), text);
const send = () => fireEvent.press(screen.getByTestId('report-send'));

beforeEach(() => {
  mockNativeSettings();
  reports.send.mockReset().mockResolvedValue(undefined);
  const ana = {
    linkId: 'link-1',
    clientId: 'cli-1',
    fullName: 'Ana Pérez',
    startedAt: '2026-12-01T10:00:00Z',
  };
  jest.mocked(clientsRepository).list.mockReset().mockResolvedValue([ana]);
  jest.mocked(clientsRepository).get.mockReset().mockResolvedValue(ana);
  jest.mocked(linksRepository).myProfessional.mockReset().mockResolvedValue({
    linkId: 'link-1',
    startedAt: '2026-12-01T10:00:00Z',
    fullName: 'Luis Gil',
    businessName: null,
  });
  jest.mocked(todayRepository).activeDiet.mockReset().mockResolvedValue(null);
  jest.mocked(routineRepository).activeRoutine.mockReset().mockResolvedValue(null);
  onboarding.readState.mockReset();
  useSessionStore.setState(LOADING_SESSION);
  useToastStore.setState({ toast: null });
});

describe('denunciar (T9.1)', () => {
  it('el cliente llega desde la tarjeta de su profesional, lo cuenta y vuelve', async () => {
    await openZone('client');
    await fireEvent.press(await screen.findByRole('button', { name: 'Denunciar a Luis Gil' }));
    await waitFor(() => {
      expect(screen).toHavePathname('/client/report');
    });
    expect(screen.getByText(texts.intro.client)).toBeOnTheScreen();

    await choose('danger');
    await write('  En «Volumen» pone que no coma. ');
    await send();

    expect(await screen.findByText(texts.sent.title)).toBeOnTheScreen();
    expect(screen.getByText(texts.sent.leave.client)).toBeOnTheScreen();
    expect(screen.queryByTestId('report-send')).toBeNull();
    expect(reports.send.mock.calls).toEqual([
      [
        {
          reason: 'danger',
          details: 'En «Volumen» pone que no coma.',
          clientId: null,
          photoId: null,
        },
      ],
    ]);

    await fireEvent.press(screen.getByRole('button', { name: texts.sent.back }));
    await waitFor(() => {
      expect(screen).toHavePathname('/client');
    });
  });

  it('el profesional llega desde la ficha del cliente', async () => {
    await openZone('professional');
    await testRouter.navigate('/professional/client/cli-1');
    await fireEvent.press(await screen.findByRole('button', { name: 'Denunciar a Ana Pérez' }));
    await waitFor(() => {
      expect(screen).toHavePathname('/professional/client/cli-1/report');
    });
    expect(screen.getByText(texts.intro.professional)).toBeOnTheScreen();
    expect(screen.queryByTestId('report-photo-note')).toBeNull();

    await choose('harassment');
    await write('En el check-in del lunes');
    await send();

    expect(await screen.findByText(texts.sent.leave.professional)).toBeOnTheScreen();
    expect(reports.send).toHaveBeenCalledWith({
      reason: 'harassment',
      details: 'En el check-in del lunes',
      clientId: 'cli-1',
      photoId: null,
    });
  });

  it('una foto se denuncia solo con el motivo', async () => {
    await openRoute('/professional/client/cli-1/report?photoId=p-1');
    expect(screen.getByTestId('report-photo-note')).toBeOnTheScreen();
    expect(screen.getByLabelText(texts.details.optional)).toBeOnTheScreen();

    await choose('minor');
    await send();

    await screen.findByText(texts.sent.title);
    expect(reports.send).toHaveBeenCalledWith({
      reason: 'minor',
      details: null,
      clientId: 'cli-1',
      photoId: 'p-1',
    });
  });

  it('sin motivo ni texto dice qué falta y no manda nada', async () => {
    await openRoute('/client/report');

    await send();

    expect(await screen.findByText(texts.errors.reason)).toBeOnTheScreen();
    expect(screen.getByText(texts.errors.details)).toBeOnTheScreen();
    expect(reports.send).not.toHaveBeenCalled();

    await choose('other');
    await waitFor(() => {
      expect(screen.queryByText(texts.errors.reason)).toBeNull();
    });
    expect(screen.getByText(texts.errors.details)).toBeOnTheScreen();
  });

  it('solo se elige un motivo', async () => {
    await openRoute('/client/report');

    await choose('sexual');
    await choose('privacy');

    expect(
      screen
        .getAllByRole('radio')
        .filter((radio) => radio.props['accessibilityState'].checked === true)
        .map((radio) => radio.props['accessibilityLabel']),
    ).toEqual([texts.reasons.privacy]);
  });

  it('si falla lo dice, conserva lo escrito y «Reintentar» lo manda', async () => {
    reports.send.mockRejectedValueOnce(new AppError('network'));
    await openRoute('/client/report');
    await choose('other');
    await write('Algo que tardé en escribir');
    await send();

    expect(await screen.findByText(errorsTexts.network)).toBeOnTheScreen();
    expect(screen.getByTestId('report-details').props['value']).toBe('Algo que tardé en escribir');

    await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByText(texts.sent.title)).toBeOnTheScreen();
    expect(reports.send).toHaveBeenCalledTimes(2);
  });

  it('con otra cuenta ya abierta no se manda en su nombre', async () => {
    reports.send.mockRejectedValueOnce(new AppError('network'));
    await openRoute('/client/report');
    await choose('other');
    await write('Algo');
    await send();
    await screen.findByText(errorsTexts.network);
    const retry = useToastStore.getState().toast?.onRetry;
    expect(retry).toBeDefined();

    await act(() => {
      useSessionStore.getState().applySession(fakeAuthSession('u-2'));
    });
    await act(async () => {
      retry?.();
      await jest.advanceTimersByTimeAsync(50);
    });

    expect(reports.send).toHaveBeenCalledTimes(1);
  });
});
