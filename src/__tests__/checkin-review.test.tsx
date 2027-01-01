import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { testRouter } from 'expo-router/testing-library';

import '@/core/i18n';
import { AppError } from '@/core/errors';
import checkinsTexts from '@/core/i18n/locales/es/checkins.json';
import errorsTexts from '@/core/i18n/locales/es/errors.json';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useRecoveryStore } from '@/features/auth/hooks/recovery-store';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';
import { checkinAssignmentRepository } from '@/features/checkins/data/assignment-repository';
import { checkinRecordsRepository } from '@/features/checkins/data/checkin-records-repository';
import {
  INBOX_LIMIT,
  type CheckinDetail,
  type InboxItem,
} from '@/features/checkins/domain/records';
import { clientsRepository } from '@/features/clients/data/clients-repository';
import type { ClientSummary } from '@/features/clients/domain/client-list';
import { useToastStore } from '@/features/feedback/hooks/toast-store';
import { onboardingRepository } from '@/features/onboarding/data/onboarding-repository';
import { renderApp } from '@/testing/render-app';
import { mockNativeSettings } from '@/ui/test-utils';

jest.mock('@/features/checkins/data/checkin-records-repository', () => ({
  checkinRecordsRepository: {
    inbox: jest.fn(),
    forClient: jest.fn(),
    read: jest.fn(),
    review: jest.fn(),
  },
}));
jest.mock('@/features/checkins/data/assignment-repository', () => ({
  checkinAssignmentRepository: { read: jest.fn(), assign: jest.fn(), clear: jest.fn() },
}));
jest.mock('@/features/clients/data/clients-repository', () => ({
  CLIENT_LIST_LIMIT: 500,
  clientsRepository: { list: jest.fn(), get: jest.fn() },
}));
jest.mock('@/features/onboarding/data/onboarding-repository', () => ({
  onboardingRepository: {
    readState: jest.fn(),
    previewInvitation: jest.fn(),
    completeOnboarding: jest.fn(),
    recordConsent: jest.fn(),
  },
}));

const records = jest.mocked(checkinRecordsRepository);
const assignments = jest.mocked(checkinAssignmentRepository);
const clients = jest.mocked(clientsRepository);
const onboarding = jest.mocked(onboardingRepository);
const texts = checkinsTexts.review;

// El primer `renderApp` de la suite carga todo el árbol de rutas y, con la pasada completa de Jest en paralelo, los 5 s por defecto se
// quedan justos.
jest.setTimeout(20_000);

const ANA: ClientSummary = {
  linkId: 'link-1',
  clientId: 'cli-1',
  fullName: 'Ana Pérez',
  startedAt: '2026-12-01T10:00:00Z',
};

const SUBMITTED: InboxItem = {
  id: 'c-1',
  clientId: 'cli-1',
  clientName: 'Ana Pérez',
  dueOn: '2026-12-07',
  status: 'submitted',
  submittedAt: '2026-12-08T10:00:00Z',
  reviewedAt: null,
  feedback: null,
};

const DETAIL: CheckinDetail = {
  ...SUBMITTED,
  answers: [
    { questionId: 'q-1', label: 'Energía', answer: { type: 'scale', value: 8 } },
    {
      questionId: 'q-2',
      label: 'Peso de hoy',
      answer: { type: 'number', value: 72.5, unit: 'kg' },
    },
    { questionId: 'q-3', label: '¿Dormiste bien?', answer: { type: 'yes_no', value: false } },
    { questionId: 'q-4', label: 'Ánimo', answer: { type: 'single_choice', value: 'Bien' } },
    { questionId: 'q-5', label: 'Molestias', answer: { type: 'multi_choice', value: ['A', 'C'] } },
    { questionId: 'q-6', label: 'Comentarios', answer: { type: 'text', value: 'Todo bien' } },
  ],
};

const REVIEWED: CheckinDetail = {
  ...DETAIL,
  status: 'reviewed',
  reviewedAt: '2026-12-09T08:00:00Z',
  feedback: 'Sigue así',
};

/** Una pasada de la zona del profesional con el alta completa. */
async function openProfessional() {
  useSessionStore.getState().applySession(fakeAuthSession('pro-1'));
  onboarding.readState.mockResolvedValue({ completed: true, role: 'professional' });
  await renderApp('/professional');
  await waitFor(() => {
    expect(screen).toHavePathname('/professional');
  });
}

/** Entra a una ruta de la zona (un enlace en frío a ella pierde el destino: ADR 0017). */
async function openRoute(path: string) {
  await openProfessional();
  await testRouter.navigate(path);
}

const never = () => new Promise<never>(() => undefined);

beforeEach(() => {
  mockNativeSettings();
  for (const fn of Object.values(records)) {
    fn.mockReset();
  }
  records.inbox.mockResolvedValue([SUBMITTED]);
  records.forClient.mockResolvedValue([]);
  records.read.mockResolvedValue(DETAIL);
  records.review.mockResolvedValue(undefined);
  assignments.read.mockReset().mockResolvedValue(null);
  clients.list.mockReset().mockResolvedValue([ANA]);
  clients.get.mockReset().mockResolvedValue(ANA);
  onboarding.readState.mockReset();
  useSessionStore.setState(LOADING_SESSION);
  useRecoveryStore.setState({ pending: false });
  useToastStore.setState({ toast: null });
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('entrada desde Clientes', () => {
  it('«Check-ins por revisar» abre la bandeja', async () => {
    await openProfessional();
    await testRouter.navigate('/professional/clients');

    await fireEvent.press(await screen.findByTestId('clients-open-checkins'));

    await waitFor(() => {
      expect(screen).toHavePathname('/professional/checkins');
    });
    expect(await screen.findByTestId(`checkin-inbox-${SUBMITTED.id}`)).toBeOnTheScreen();
  });
});

describe('bandeja del profesional (T7.10)', () => {
  it('lista los check-ins enviados con el cliente, el día y cuándo se enviaron', async () => {
    await openRoute('/professional/checkins');

    const row = await screen.findByTestId(`checkin-inbox-${SUBMITTED.id}`);
    expect(within(row).getByText('Ana Pérez')).toBeOnTheScreen();
    expect(
      within(row).getByText(
        'Check-in del 7 de diciembre de 2026 · enviado el 8 de diciembre de 2026',
      ),
    ).toBeOnTheScreen();
    expect(screen.getByText(texts.inbox.intro)).toBeOnTheScreen();
    expect(records.inbox).toHaveBeenCalled();
  });

  it('cuenta los pendientes, en singular y en plural', async () => {
    await openRoute('/professional/checkins');
    expect(await screen.findByText('1 check-in por revisar')).toBeOnTheScreen();
  });

  it('con varios, los enseña en el orden recibido y los cuenta en plural', async () => {
    records.inbox.mockResolvedValue([
      { ...SUBMITTED, id: 'c-a', clientName: 'Ana Pérez' },
      { ...SUBMITTED, id: 'c-b', clientName: 'Beto Ruiz' },
    ]);
    await openRoute('/professional/checkins');

    expect(await screen.findByText('2 check-ins por revisar')).toBeOnTheScreen();
    const names = screen
      .getAllByText(/^(Ana Pérez|Beto Ruiz)$/)
      .map((title) => title.props.children as string);
    expect(names).toEqual(['Ana Pérez', 'Beto Ruiz']);
  });

  it('un cliente sin nombre sale como «Cliente sin nombre»', async () => {
    records.inbox.mockResolvedValue([{ ...SUBMITTED, clientName: null }]);
    await openRoute('/professional/checkins');

    const row = await screen.findByTestId(`checkin-inbox-${SUBMITTED.id}`);
    expect(within(row).getByText(texts.unnamed)).toBeOnTheScreen();
  });

  it('sin check-ins por revisar lo dice', async () => {
    records.inbox.mockResolvedValue([]);
    await openRoute('/professional/checkins');

    expect(await screen.findByTestId('checkin-inbox-empty')).toHaveTextContent(texts.inbox.empty);
    expect(screen.queryByTestId('checkin-inbox-count')).toBeNull();
  });

  it('al llegar al tope lo dice', async () => {
    records.inbox.mockResolvedValue(
      Array.from({ length: INBOX_LIMIT }, (_, index) => ({ ...SUBMITTED, id: `c-${index}` })),
    );
    await openRoute('/professional/checkins');

    expect(await screen.findByText(`${INBOX_LIMIT} check-ins por revisar`)).toBeOnTheScreen();
    expect(screen.getByText(/^Se enseñan los 100 que más llevan esperando/)).toBeOnTheScreen();
  });

  it('por debajo del tope no avisa de nada', async () => {
    await openRoute('/professional/checkins');
    await screen.findByTestId(`checkin-inbox-${SUBMITTED.id}`);

    expect(screen.queryByText(/Se enseñan los/)).toBeNull();
  });

  it('«Cargando…» mientras se lee', async () => {
    records.inbox.mockReturnValue(never());
    await openRoute('/professional/checkins');

    expect(await screen.findByText(texts.inbox.loading)).toBeOnTheScreen();
    expect(screen.queryByTestId('checkin-inbox-empty')).toBeNull();
  });

  it('si la lectura falla sin datos dice el fallo y «Reintentar» lo vuelve a pedir', async () => {
    records.inbox.mockRejectedValueOnce(new AppError('server'));
    await openRoute('/professional/checkins');

    expect(await screen.findByText(errorsTexts.server)).toBeOnTheScreen();
    expect(screen.queryByTestId('checkin-inbox-empty')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: texts.inbox.retry }));

    expect(await screen.findByTestId(`checkin-inbox-${SUBMITTED.id}`)).toBeOnTheScreen();
  });

  it('una fila abre ESE check-in', async () => {
    await openRoute('/professional/checkins');

    await fireEvent.press(await screen.findByTestId(`checkin-inbox-${SUBMITTED.id}`));

    await waitFor(() => {
      expect(screen).toHavePathname(`/professional/checkin/${SUBMITTED.id}`);
    });
    expect(await screen.findByTestId('checkin-review')).toBeOnTheScreen();
    expect(records.read).toHaveBeenCalledWith(SUBMITTED.id);
  });
});

describe('revisar un check-in (T7.10)', () => {
  const open = () => openRoute(`/professional/checkin/${SUBMITTED.id}`);

  it('enseña quién lo envió, cuándo y que está por revisar', async () => {
    await open();

    expect(
      await screen.findByText('Check-in del 7 de diciembre de 2026', { exact: true }),
    ).toBeOnTheScreen();
    expect(screen.getByText('De Ana Pérez')).toBeOnTheScreen();
    expect(screen.getByText('Enviado el 8 de diciembre de 2026')).toBeOnTheScreen();
    expect(screen.getByTestId('checkin-review-status')).toHaveTextContent('Por revisar');
    expect(screen.queryByText(/^Revisado el/)).toBeNull();
  });

  it('un cliente sin nombre sale como «Cliente sin nombre»', async () => {
    records.read.mockResolvedValue({ ...DETAIL, clientName: null });
    await open();

    expect(await screen.findByText(`De ${texts.unnamed}`)).toBeOnTheScreen();
  });

  it('enseña cada respuesta con su pregunta, formateada según su tipo', async () => {
    await open();

    const answer = async (id: string, label: string, value: string) => {
      const item = await screen.findByTestId(`checkin-answer-${id}`);
      expect(within(item).getByText(label)).toBeOnTheScreen();
      expect(within(item).getByText(value)).toBeOnTheScreen();
    };
    await answer('q-1', 'Energía', '8 de 10');
    await answer('q-2', 'Peso de hoy', '72,5 kg');
    await answer('q-3', '¿Dormiste bien?', 'No');
    await answer('q-4', 'Ánimo', 'Bien');
    await answer('q-5', 'Molestias', 'A, C');
    await answer('q-6', 'Comentarios', 'Todo bien');
  });

  it('un «sí» se lee «Sí» y una respuesta numérica sin decimales no los inventa', async () => {
    records.read.mockResolvedValue({
      ...DETAIL,
      answers: [
        { questionId: 'q-a', label: 'A', answer: { type: 'yes_no', value: true } },
        { questionId: 'q-b', label: 'B', answer: { type: 'number', value: 70 } },
      ],
    });
    await open();

    expect(
      within(await screen.findByTestId('checkin-answer-q-a')).getByText('Sí'),
    ).toBeOnTheScreen();
    expect(within(screen.getByTestId('checkin-answer-q-b')).getByText('70')).toBeOnTheScreen();
  });

  it('un check-in sin respuestas lo dice', async () => {
    records.read.mockResolvedValue({ ...DETAIL, answers: [] });
    await open();

    expect(await screen.findByTestId('checkin-answers-empty')).toHaveTextContent(
      checkinsTexts.records.answers.empty,
    );
  });

  it('ofrece el comentario opcional y el botón de revisar', async () => {
    await open();

    expect(await screen.findByTestId('checkin-review-form')).toBeOnTheScreen();
    expect(screen.getByText(texts.feedback.helper)).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: texts.feedback.send })).toBeOnTheScreen();
    expect(screen.queryByTestId('checkin-review-given')).toBeNull();
  });

  it('revisar con comentario lo envía sin los espacios de los extremos y pasa a «Revisado»', async () => {
    records.review.mockImplementation(() => {
      records.read.mockResolvedValue({ ...REVIEWED, feedback: 'Muy bien esta semana' });
      return Promise.resolve();
    });
    await open();
    await fireEvent.changeText(
      await screen.findByTestId('checkin-review-feedback'),
      '  Muy bien esta semana  ',
    );

    await fireEvent.press(screen.getByTestId('checkin-review-send'));

    await waitFor(() => {
      expect(records.review).toHaveBeenCalledWith(SUBMITTED.id, 'Muy bien esta semana');
    });
    expect(await screen.findByTestId('checkin-review-given')).toBeOnTheScreen();
    expect(screen.getByText('Muy bien esta semana')).toBeOnTheScreen();
    expect(screen.getByTestId('checkin-review-status')).toHaveTextContent('Revisado');
    expect(screen.getByText('Revisado el 9 de diciembre de 2026')).toBeOnTheScreen();
    expect(screen.queryByTestId('checkin-review-form')).toBeNull();
  });

  it('mientras se envía, el botón de revisar queda ocupado y no se puede pulsar otra vez', async () => {
    let finish: () => void = () => undefined;
    records.review.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          finish = () => {
            records.read.mockResolvedValue({ ...REVIEWED, feedback: null });
            resolve();
          };
        }),
    );
    await open();
    await fireEvent.press(await screen.findByTestId('checkin-review-send'));

    await waitFor(() => {
      expect(screen.getByTestId('checkin-review-send')).toBeBusy();
    });
    await fireEvent.press(screen.getByTestId('checkin-review-send'));
    expect(records.review).toHaveBeenCalledTimes(1);

    await act(async () => {
      finish();
      await Promise.resolve();
    });
    expect(await screen.findByTestId('checkin-review-given')).toBeOnTheScreen();
  });

  it('revisar sin escribir nada lo envía sin comentario y lo dice', async () => {
    records.review.mockImplementation(() => {
      records.read.mockResolvedValue({ ...REVIEWED, feedback: null });
      return Promise.resolve();
    });
    await open();
    await fireEvent.press(await screen.findByTestId('checkin-review-send'));

    await waitFor(() => {
      expect(records.review).toHaveBeenCalledWith(SUBMITTED.id, null);
    });
    expect(await screen.findByText(texts.feedback.none)).toBeOnTheScreen();
  });

  it('un comentario en blanco cuenta como «sin comentario»', async () => {
    await open();
    await fireEvent.changeText(await screen.findByTestId('checkin-review-feedback'), '   \n  ');

    await fireEvent.press(screen.getByTestId('checkin-review-send'));

    await waitFor(() => {
      expect(records.review).toHaveBeenCalledWith(SUBMITTED.id, null);
    });
  });

  it('un comentario demasiado largo da error y no se envía', async () => {
    await open();
    await fireEvent.changeText(
      await screen.findByTestId('checkin-review-feedback'),
      'a'.repeat(2001),
    );

    await fireEvent.press(screen.getByTestId('checkin-review-send'));

    expect(
      await screen.findByText('El comentario es demasiado largo: el máximo son 2000 caracteres.'),
    ).toBeOnTheScreen();
    expect(records.review).not.toHaveBeenCalled();
  });

  it('un comentario solo con caracteres invisibles da error y no se envía', async () => {
    await open();
    await fireEvent.changeText(await screen.findByTestId('checkin-review-feedback'), '⠀⠀');

    await fireEvent.press(screen.getByTestId('checkin-review-send'));

    expect(await screen.findByText(texts.feedback.errors.invisible)).toBeOnTheScreen();
    expect(records.review).not.toHaveBeenCalled();
  });

  it('si el servidor falla, el comentario se conserva y el aviso lleva «Reintentar»', async () => {
    records.review.mockRejectedValueOnce(new AppError('network'));
    await open();
    await fireEvent.changeText(
      await screen.findByTestId('checkin-review-feedback'),
      'Mi comentario',
    );

    await fireEvent.press(screen.getByTestId('checkin-review-send'));

    expect(await screen.findByText(errorsTexts.network)).toBeOnTheScreen();
    expect(screen.getByTestId('checkin-review-feedback').props.value).toBe('Mi comentario');
    expect(screen.getByTestId('checkin-review-form')).toBeOnTheScreen();

    records.review.mockImplementation(() => {
      records.read.mockResolvedValue({ ...REVIEWED, feedback: 'Mi comentario' });
      return Promise.resolve();
    });
    await fireEvent.press(
      within(screen.getByTestId('toast')).getByRole('button', { name: 'Reintentar' }),
    );

    await waitFor(() => {
      expect(records.review).toHaveBeenCalledTimes(2);
    });
    expect(records.review).toHaveBeenLastCalledWith(SUBMITTED.id, 'Mi comentario');
    expect(await screen.findByTestId('checkin-review-given')).toBeOnTheScreen();
  });

  it('si ya se había revisado desde otro sitio (conflicto), avisa y la pantalla pasa a enseñar lo que hay', async () => {
    records.review.mockImplementation(() => {
      records.read.mockResolvedValue({ ...REVIEWED, feedback: 'Lo dejé desde la tableta' });
      return Promise.reject(new AppError('conflict'));
    });
    await open();
    await fireEvent.press(await screen.findByTestId('checkin-review-send'));

    expect(await screen.findByText(errorsTexts.conflict)).toBeOnTheScreen();
    expect(await screen.findByText('Lo dejé desde la tableta')).toBeOnTheScreen();
    expect(screen.queryByTestId('checkin-review-form')).toBeNull();
    expect(
      within(screen.getByTestId('toast')).queryByRole('button', { name: 'Reintentar' }),
    ).toBeNull();
  });

  it('uno ya revisado enseña el comentario dado y no ofrece revisarlo otra vez', async () => {
    records.read.mockResolvedValue(REVIEWED);
    await open();

    expect(await screen.findByTestId('checkin-review-given')).toBeOnTheScreen();
    expect(screen.getByText('Sigue así')).toBeOnTheScreen();
    expect(screen.getByTestId('checkin-review-status')).toHaveTextContent('Revisado');
    expect(screen.queryByTestId('checkin-review-form')).toBeNull();
    expect(screen.queryByTestId('checkin-review-send')).toBeNull();
  });

  it('uno revisado sin comentario lo dice', async () => {
    records.read.mockResolvedValue({ ...REVIEWED, feedback: null });
    await open();

    expect(await screen.findByText(texts.feedback.none)).toBeOnTheScreen();
  });

  it('uno que ya no se ve dice que no está disponible', async () => {
    records.read.mockResolvedValue(null);
    await open();

    expect(await screen.findByTestId('checkin-review-gone')).toHaveTextContent(texts.detail.gone);
    expect(screen.queryByTestId('checkin-review-form')).toBeNull();
  });

  it('«Cargando el check-in…» mientras se lee', async () => {
    records.read.mockReturnValue(never());
    await open();

    expect(await screen.findByText(texts.detail.loading)).toBeOnTheScreen();
  });

  it('si la lectura falla sin datos, dice el fallo y «Reintentar» lo vuelve a pedir', async () => {
    records.read.mockRejectedValueOnce(new AppError('server'));
    await open();

    expect(await screen.findByText(errorsTexts.server)).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: texts.detail.retry }));

    expect(await screen.findByTestId('checkin-review-form')).toBeOnTheScreen();
  });
});

describe('pestaña «Check-ins» de la ficha (T7.10)', () => {
  const openTab = async () => {
    await openRoute('/professional/client/cli-1');
    await fireEvent.press(await screen.findByTestId('client-tab-checkins'));
    await screen.findByTestId('checkin-assignment-card');
  };

  it('pide los check-ins de ESE cliente', async () => {
    await openTab();

    await screen.findByTestId('client-checkins-received');
    expect(records.forClient).toHaveBeenCalledWith('cli-1');
  });

  it('un cliente sin check-ins enviados lo dice con su nombre', async () => {
    await openTab();

    expect(await screen.findByTestId('client-checkins-empty')).toHaveTextContent(
      'Ana Pérez aún no ha enviado ningún check-in.',
    );
  });

  it('lista los enviados y los revisados con su estado en texto', async () => {
    records.forClient.mockResolvedValue([
      { ...SUBMITTED, id: 'c-3', dueOn: '2026-12-14', submittedAt: '2026-12-15T10:00:00Z' },
      {
        ...SUBMITTED,
        id: 'c-2',
        dueOn: '2026-12-07',
        status: 'reviewed',
        reviewedAt: '2026-12-09T08:00:00Z',
        feedback: 'Bien',
      },
      {
        ...SUBMITTED,
        id: 'c-1',
        dueOn: '2026-11-30',
        status: 'reviewed',
        reviewedAt: '2026-12-02T08:00:00Z',
        feedback: null,
      },
    ]);
    await openTab();

    const pending = await screen.findByTestId('client-checkin-c-3');
    expect(within(pending).getByText('Check-in del 14 de diciembre de 2026')).toBeOnTheScreen();
    expect(
      within(pending).getByText('Por revisar · enviado el 15 de diciembre de 2026'),
    ).toBeOnTheScreen();
    const withFeedback = screen.getByTestId('client-checkin-c-2');
    expect(
      within(withFeedback).getByText('Revisado el 9 de diciembre de 2026, con tu comentario'),
    ).toBeOnTheScreen();
    const without = screen.getByTestId('client-checkin-c-1');
    expect(within(without).getByText('Revisado el 2 de diciembre de 2026')).toBeOnTheScreen();
  });

  it('una fila abre ESE check-in', async () => {
    records.forClient.mockResolvedValue([{ ...SUBMITTED, id: 'c-3' }]);
    await openTab();

    await fireEvent.press(await screen.findByTestId('client-checkin-c-3'));

    await waitFor(() => {
      expect(screen).toHavePathname('/professional/checkin/c-3');
    });
    expect(records.read).toHaveBeenCalledWith('c-3');
  });

  it('si la lectura falla dice el fallo y «Reintentar los check-ins recibidos» lo vuelve a pedir', async () => {
    // Falla hasta que se pulsa: el resumen de la ficha ya los pide antes de abrir la pestaña.
    records.forClient.mockRejectedValue(new AppError('server'));
    await openTab();

    expect(await screen.findByText(errorsTexts.server)).toBeOnTheScreen();
    records.forClient.mockResolvedValue([]);
    await fireEvent.press(screen.getByRole('button', { name: texts.client.retry }));

    expect(await screen.findByTestId('client-checkins-empty')).toBeOnTheScreen();
  });

  it('mientras lee dice que está cargando', async () => {
    records.forClient.mockReturnValue(never());
    await openTab();

    expect(await screen.findByText(texts.client.loading)).toBeOnTheScreen();
    expect(screen.queryByTestId('client-checkins-empty')).toBeNull();
  });
});
