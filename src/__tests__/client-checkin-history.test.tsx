import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { testRouter } from 'expo-router/testing-library';

import '@/core/i18n';
import { AppError } from '@/core/errors';
import type * as OfflineModule from '@/core/offline';
import { hasPendingSyncWrites, setActiveSyncSession } from '@/core/offline';
import checkinsTexts from '@/core/i18n/locales/es/checkins.json';
import errorsTexts from '@/core/i18n/locales/es/errors.json';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useRecoveryStore } from '@/features/auth/hooks/recovery-store';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';
import { checkinRecordsRepository } from '@/features/checkins/data/checkin-records-repository';
import { clientCheckinRepository } from '@/features/checkins/data/client-checkin-repository';
import type { CheckinDetail, CheckinRecord } from '@/features/checkins/domain/records';
import { useToastStore } from '@/features/feedback/hooks/toast-store';
import { linksRepository } from '@/features/links/data/links-repository';
import { onboardingRepository } from '@/features/onboarding/data/onboarding-repository';
import { todayRepository } from '@/features/today/data/today-repository';
import { failureOf } from '@/testing/outbox-fixtures';
import { renderApp } from '@/testing/render-app';
import { startTestSyncSession } from '@/testing/test-sync-session';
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
jest.mock('@/core/offline', () => ({
  ...jest.requireActual<typeof OfflineModule>('@/core/offline'),
  hasPendingSyncWrites: jest.fn(),
}));
jest.mock('@/features/checkins/data/client-checkin-repository', () => ({
  clientCheckinRepository: { pending: jest.fn(), submit: jest.fn() },
}));
jest.mock('@/features/checkins/data/checkin-records-repository', () => ({
  checkinRecordsRepository: { forClient: jest.fn(), read: jest.fn() },
}));

const onboarding = jest.mocked(onboardingRepository);
const links = jest.mocked(linksRepository);
const today = jest.mocked(todayRepository);
const pendingRepo = jest.mocked(clientCheckinRepository);
const records = jest.mocked(checkinRecordsRepository);
const pendingWrites = jest.mocked(hasPendingSyncWrites);
const texts = checkinsTexts.client;

// El primer `renderApp` de la suite carga todo el árbol de rutas y, con la pasada completa de Jest en paralelo, los 5 s por defecto se
// quedan justos.
jest.setTimeout(20_000);

const SUBMITTED: CheckinRecord = {
  id: 'c-3',
  clientId: 'cli-1',
  dueOn: '2026-12-14',
  status: 'submitted',
  submittedAt: '2026-12-15T10:00:00Z',
  reviewedAt: null,
  feedback: null,
};
const WITH_FEEDBACK: CheckinRecord = {
  ...SUBMITTED,
  id: 'c-2',
  dueOn: '2026-12-07',
  status: 'reviewed',
  reviewedAt: '2026-12-09T08:00:00Z',
  feedback: 'Muy bien, sigue así',
};
const WITHOUT_FEEDBACK: CheckinRecord = {
  ...WITH_FEEDBACK,
  id: 'c-1',
  dueOn: '2026-11-30',
  reviewedAt: '2026-12-02T08:00:00Z',
  feedback: null,
};

const DETAIL: CheckinDetail = {
  ...WITH_FEEDBACK,
  clientName: 'Ana Pérez',
  answers: [
    { questionId: 'q-1', label: 'Energía', answer: { type: 'scale', value: 8 } },
    { questionId: 'q-2', label: '¿Dormiste bien?', answer: { type: 'yes_no', value: true } },
    { questionId: 'q-3', label: 'Comentarios', answer: { type: 'text', value: 'Todo bien' } },
  ],
};

async function openClient() {
  useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
  onboarding.readState.mockResolvedValue({ completed: true, role: 'client' });
  await renderApp('/client');
  await waitFor(() => {
    expect(screen).toHavePathname('/client');
  });
}

async function openTab() {
  await openClient();
  await testRouter.navigate('/client/check-in');
  await waitFor(() => {
    expect(screen).toHavePathname('/client/check-in');
  });
}

const openRoute = async (path: string) => {
  await openClient();
  await testRouter.navigate(path);
};

const never = () => new Promise<never>(() => undefined);

beforeEach(() => {
  mockNativeSettings();
  pendingWrites.mockReset().mockResolvedValue(false);
  onboarding.readState.mockReset();
  links.myProfessional.mockReset().mockResolvedValue(null);
  today.activeDiet.mockReset().mockResolvedValue(null);
  pendingRepo.pending.mockReset().mockResolvedValue(null);
  pendingRepo.submit.mockReset().mockResolvedValue(undefined);
  records.forClient.mockReset().mockResolvedValue([SUBMITTED, WITH_FEEDBACK, WITHOUT_FEEDBACK]);
  records.read.mockReset().mockResolvedValue(DETAIL);
  useSessionStore.setState(LOADING_SESSION);
  useRecoveryStore.setState({ pending: false });
  useToastStore.setState({ toast: null });
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('historial de la pestaña «Check-in» (T7.10)', () => {
  it('lee los check-ins del propio cliente', async () => {
    await openTab();

    expect(await screen.findByTestId('checkin-history')).toBeOnTheScreen();
    await screen.findByTestId('checkin-history-c-3');
    expect(records.forClient).toHaveBeenCalledWith('cli-1');
  });

  it('enseña cada uno con su día y su estado en texto', async () => {
    await openTab();

    const waiting = await screen.findByTestId('checkin-history-c-3');
    expect(within(waiting).getByText('Check-in del 14 de diciembre de 2026')).toBeOnTheScreen();
    expect(within(waiting).getByText(texts.history.status.submitted)).toBeOnTheScreen();
    const withFeedback = screen.getByTestId('checkin-history-c-2');
    expect(within(withFeedback).getByText('Check-in del 7 de diciembre de 2026')).toBeOnTheScreen();
    expect(
      within(withFeedback).getByText(texts.history.status.reviewedWithFeedback),
    ).toBeOnTheScreen();
    const withoutFeedback = screen.getByTestId('checkin-history-c-1');
    expect(within(withoutFeedback).getByText(texts.history.status.reviewed)).toBeOnTheScreen();
  });

  it('sin check-ins enviados lo dice', async () => {
    records.forClient.mockResolvedValue([]);
    await openTab();

    expect(await screen.findByTestId('checkin-history-empty')).toHaveTextContent(
      texts.history.empty,
    );
  });

  it('uno enviado sin red no desaparece: dice que está enviado y espera, y no que nunca se envió ninguno', async () => {
    records.forClient.mockResolvedValue([]);
    const { session, send, input } = await startTestSyncSession();
    send.mockRejectedValue(failureOf('network'));
    await session.enqueue(input('c-9', { entity: 'checkin', op: 'submit', payload: '{}' }));
    setActiveSyncSession(session);
    await openTab();

    expect(await screen.findByTestId('checkin-waiting')).toHaveTextContent(texts.history.waiting);
    expect(screen.queryByTestId('checkin-history-empty')).toBeNull();

    setActiveSyncSession(null);
    await session.stop();
  });

  it('convive con el check-in pendiente de responder', async () => {
    pendingRepo.pending.mockResolvedValue({
      id: 'c-9',
      dueOn: '2026-12-21',
      templateId: 't-1',
      questions: [],
    });
    await openTab();

    expect(await screen.findByTestId('checkin-pending')).toBeOnTheScreen();
    expect(await screen.findByTestId('checkin-history-c-3')).toBeOnTheScreen();
  });

  it('el historial se lee aunque no haya check-in pendiente', async () => {
    pendingRepo.pending.mockResolvedValue(null);
    await openTab();

    expect(await screen.findByTestId('checkin-none')).toBeOnTheScreen();
    expect(await screen.findByTestId('checkin-history-c-3')).toBeOnTheScreen();
  });

  it('«Cargando…» mientras se lee', async () => {
    records.forClient.mockReturnValue(never());
    await openTab();

    expect(await screen.findByText(texts.history.loading)).toBeOnTheScreen();
    expect(screen.queryByTestId('checkin-history-empty')).toBeNull();
  });

  it('si la lectura falla sin datos, dice el fallo y «Reintentar el historial» lo vuelve a pedir', async () => {
    records.forClient.mockRejectedValueOnce(new AppError('server'));
    await openTab();

    expect(await screen.findByText(errorsTexts.server)).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: texts.history.retry }));

    expect(await screen.findByTestId('checkin-history-c-3')).toBeOnTheScreen();
  });

  it('al volver a la pestaña se vuelve a leer: el comentario del profesional aparece sin reiniciar', async () => {
    records.forClient.mockResolvedValue([SUBMITTED]);
    await openTab();
    const waiting = await screen.findByTestId('checkin-history-c-3');
    expect(within(waiting).getByText(texts.history.status.submitted)).toBeOnTheScreen();
    await testRouter.navigate('/client');
    await waitFor(() => {
      expect(screen).toHavePathname('/client');
    });

    records.forClient.mockResolvedValue([
      { ...SUBMITTED, status: 'reviewed', reviewedAt: '2026-12-16T08:00:00Z', feedback: 'Genial' },
    ]);
    await testRouter.navigate('/client/check-in');

    await waitFor(() => {
      expect(
        within(screen.getByTestId('checkin-history-c-3')).getByText(
          texts.history.status.reviewedWithFeedback,
        ),
      ).toBeOnTheScreen();
    });
  });

  it('una fila abre ESE check-in enviado', async () => {
    await openTab();

    await fireEvent.press(await screen.findByTestId('checkin-history-c-2'));

    await waitFor(() => {
      expect(screen).toHavePathname('/client/checkin/sent/c-2');
    });
    expect(await screen.findByTestId('checkin-sent')).toBeOnTheScreen();
    expect(records.read).toHaveBeenCalledWith('c-2');
  });
});

describe('un check-in ya enviado (T7.10)', () => {
  const open = () => openRoute('/client/checkin/sent/c-2');

  it('enseña su día, cuándo se envió y sus respuestas', async () => {
    await open();

    expect(await screen.findByText('Check-in del 7 de diciembre de 2026')).toBeOnTheScreen();
    expect(screen.getByText('Enviado el 15 de diciembre de 2026')).toBeOnTheScreen();
    expect(within(screen.getByTestId('checkin-answer-q-1')).getByText('8 de 10')).toBeOnTheScreen();
    expect(within(screen.getByTestId('checkin-answer-q-2')).getByText('Sí')).toBeOnTheScreen();
    expect(
      within(screen.getByTestId('checkin-answer-q-3')).getByText('Todo bien'),
    ).toBeOnTheScreen();
  });

  it('enseña el comentario del profesional y cuándo lo revisó', async () => {
    await open();

    const feedback = await screen.findByTestId('checkin-sent-feedback');
    expect(within(feedback).getByText(texts.sent.feedbackTitle)).toBeOnTheScreen();
    expect(within(feedback).getByText('Muy bien, sigue así')).toBeOnTheScreen();
    expect(within(feedback).getByText('Revisado el 9 de diciembre de 2026')).toBeOnTheScreen();
    expect(screen.queryByText(texts.sent.waiting)).toBeNull();
  });

  it('revisado sin comentario dice que no dejó ninguno', async () => {
    records.read.mockResolvedValue({ ...DETAIL, feedback: null });
    await open();

    const feedback = await screen.findByTestId('checkin-sent-feedback');
    expect(within(feedback).getByText(texts.sent.noFeedback)).toBeOnTheScreen();
    expect(within(feedback).getByText('Revisado el 9 de diciembre de 2026')).toBeOnTheScreen();
  });

  it('sin revisar dice que su profesional aún no lo ha revisado', async () => {
    records.read.mockResolvedValue({
      ...DETAIL,
      status: 'submitted',
      reviewedAt: null,
      feedback: null,
    });
    await open();

    const feedback = await screen.findByTestId('checkin-sent-feedback');
    expect(within(feedback).getByText(texts.sent.waiting)).toBeOnTheScreen();
    expect(screen.queryByText(texts.sent.noFeedback)).toBeNull();
    expect(screen.queryByText(/^Revisado el/)).toBeNull();
  });

  it('no ofrece nada que escribir: es de solo lectura', async () => {
    await open();
    await screen.findByTestId('checkin-sent');

    expect(screen.queryByTestId('checkin-review-form')).toBeNull();
    expect(screen.queryByTestId('checkin-review-send')).toBeNull();
  });

  it('uno que ya no se ve dice que no está disponible', async () => {
    records.read.mockResolvedValue(null);
    await open();

    expect(await screen.findByTestId('checkin-sent-gone')).toHaveTextContent(texts.sent.gone);
  });

  it('«Cargando…» mientras se lee', async () => {
    records.read.mockReturnValue(never());
    await open();

    expect(await screen.findByText(texts.sent.loading)).toBeOnTheScreen();
  });

  it('si la lectura falla sin datos, dice el fallo y «Reintentar» lo vuelve a pedir', async () => {
    records.read.mockRejectedValueOnce(new AppError('server'));
    await open();

    expect(await screen.findByText(errorsTexts.server)).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: texts.sent.retry }));

    expect(await screen.findByTestId('checkin-sent')).toBeOnTheScreen();
  });
});
