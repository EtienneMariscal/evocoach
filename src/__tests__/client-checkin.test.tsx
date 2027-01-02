import { onlineManager } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { testRouter } from 'expo-router/testing-library';

import '@/core/i18n';
import { AppError } from '@/core/errors';
import type * as OfflineModule from '@/core/offline';
import { hasPendingSyncWrites } from '@/core/offline';
import checkinsTexts from '@/core/i18n/locales/es/checkins.json';
import errorsTexts from '@/core/i18n/locales/es/errors.json';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useRecoveryStore } from '@/features/auth/hooks/recovery-store';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';
import { checkinRecordsRepository } from '@/features/checkins/data/checkin-records-repository';
import { clientCheckinRepository } from '@/features/checkins/data/client-checkin-repository';
import type { PendingCheckin } from '@/features/checkins/domain/pending-checkin';
import { useToastStore } from '@/features/feedback/hooks/toast-store';
import { linksRepository } from '@/features/links/data/links-repository';
import { onboardingRepository } from '@/features/onboarding/data/onboarding-repository';
import { todayRepository } from '@/features/today/data/today-repository';
import { renderApp } from '@/testing/render-app';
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
const pendingWrites = jest.mocked(hasPendingSyncWrites);

jest.mock('@/features/checkins/data/checkin-records-repository', () => ({
  checkinRecordsRepository: { forClient: jest.fn() },
}));
jest.mock('@/features/checkins/data/client-checkin-repository', () => ({
  clientCheckinRepository: { pending: jest.fn(), submit: jest.fn() },
}));

const onboarding = jest.mocked(onboardingRepository);
const links = jest.mocked(linksRepository);
const today = jest.mocked(todayRepository);
const repo = jest.mocked(clientCheckinRepository);
const records = jest.mocked(checkinRecordsRepository);
const texts = checkinsTexts.client;

/** El reloj fijo: el lunes 14 de diciembre de 2026 a las 9:30. Las pruebas no dependen del día en que se ejecutan. */
const NOW = new Date(2026, 11, 14, 9, 30, 0);

const question = (
  id: string,
  position: number,
  type: PendingCheckin['questions'][number]['type'],
  extra: Partial<PendingCheckin['questions'][number]> = {},
): PendingCheckin['questions'][number] => ({
  id,
  templateId: 't-1',
  position,
  type,
  label: `Pregunta ${id}`,
  help: null,
  required: false,
  config: {},
  ...extra,
});

const CHECKIN: PendingCheckin = {
  id: 'c-1',
  dueOn: '2026-12-14',
  templateId: 't-1',
  questions: [
    question('energy', 0, 'scale', { label: 'Energía', required: true }),
    question('weight', 1, 'number', {
      label: 'Peso de hoy',
      config: { min: 30, max: 200, unit: 'kg' },
    }),
    question('sleep', 2, 'yes_no', { label: '¿Dormiste bien?' }),
    question('mood', 3, 'single_choice', {
      label: 'Ánimo',
      help: 'Cómo te has sentido',
      config: { options: ['Mal', 'Bien'] },
    }),
    question('aches', 4, 'multi_choice', {
      label: 'Molestias',
      config: { options: ['A', 'B', 'C'] },
    }),
    question('notes', 5, 'text', { label: 'Comentarios', config: { max_length: 50 } }),
  ],
};

const TAB_DATE = '14 de diciembre de 2026';

/** El «servidor»: el check-in pendiente, que deja de estarlo al enviarse. */
let server: PendingCheckin | null;

/** Abre la zona del cliente («Hoy») como la vería quien tiene el alta completa. */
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

async function openForm() {
  await openTab();
  await fireEvent.press(await screen.findByTestId('checkin-answer'));
  await waitFor(() => {
    expect(screen).toHavePathname('/client/checkin/c-1');
  });
  await screen.findByTestId('checkin-send');
}

/** Rellena las preguntas con respuestas válidas. */
async function fillAll() {
  await fireEvent.press(screen.getByTestId('checkin-q-energy-8'));
  await fireEvent.changeText(screen.getByTestId('checkin-q-weight'), '72,5');
  await fireEvent.press(screen.getByTestId('checkin-q-sleep-no'));
  await fireEvent.press(screen.getByTestId('checkin-q-mood-option-1'));
  await fireEvent.press(screen.getByTestId('checkin-q-aches-option-2'));
  await fireEvent.press(screen.getByTestId('checkin-q-aches-option-0'));
  await fireEvent.changeText(screen.getByTestId('checkin-q-notes'), '  Todo bien  ');
}

afterEach(() => {
  jest.restoreAllMocks();
  onlineManager.setOnline(true);
});

beforeEach(() => {
  jest.useFakeTimers({ now: NOW });
  pendingWrites.mockReset().mockResolvedValue(false);
  mockNativeSettings();
  onboarding.readState.mockReset();
  links.myProfessional.mockReset().mockResolvedValue(null);
  today.activeDiet.mockReset().mockResolvedValue(null);
  server = CHECKIN;
  records.forClient.mockReset().mockResolvedValue([]);
  repo.pending.mockReset().mockImplementation(() => Promise.resolve(server));
  repo.submit.mockReset().mockImplementation(() => {
    server = null;
    return Promise.resolve();
  });
  useSessionStore.setState(LOADING_SESSION);
  useRecoveryStore.setState({ pending: false });
  useToastStore.setState({ toast: null });
});

describe('pestaña «Check-in» (T7.9)', () => {
  it('lee el check-in pendiente del propio cliente', async () => {
    await openTab();

    expect(await screen.findByTestId('checkin-pending')).toBeOnTheScreen();
    expect(repo.pending).toHaveBeenCalledWith('cli-1');
  });

  it('enseña su día y cuántas preguntas tiene, con el botón para responderlo', async () => {
    await openTab();

    expect(await screen.findByText(`Tu check-in del ${TAB_DATE}`)).toBeOnTheScreen();
    expect(screen.getByText('6 preguntas')).toBeOnTheScreen();
    expect(
      screen.getByRole('button', { name: `Responder el check-in del ${TAB_DATE}` }),
    ).toBeOnTheScreen();
  });

  it('una sola pregunta va en singular', async () => {
    server = { ...CHECKIN, questions: CHECKIN.questions.slice(0, 1) };
    await openTab();

    expect(await screen.findByText('1 pregunta')).toBeOnTheScreen();
  });

  it('sin check-in pendiente lo dice y no ofrece responder', async () => {
    server = null;
    await openTab();

    expect(await screen.findByTestId('checkin-none')).toHaveTextContent(texts.tab.none);
    expect(screen.getByText(texts.tab.noneHint)).toBeOnTheScreen();
    expect(screen.queryByTestId('checkin-answer')).toBeNull();
  });

  it('«Responder» abre el formulario de ESE check-in', async () => {
    await openTab();

    await fireEvent.press(await screen.findByTestId('checkin-answer'));

    await waitFor(() => {
      expect(screen).toHavePathname('/client/checkin/c-1');
    });
  });

  it('si la lectura falla sin datos, dice el fallo con su texto y «Reintentar» lo vuelve a pedir', async () => {
    // «Hoy» también lo lee (ADR 0107): falla hasta que se reintenta.
    repo.pending.mockRejectedValue(new AppError('server'));
    await openTab();

    expect(await screen.findByText(errorsTexts.server)).toBeOnTheScreen();
    repo.pending.mockImplementation(() => Promise.resolve(server));
    await fireEvent.press(screen.getByRole('button', { name: texts.tab.retry }));

    expect(await screen.findByTestId('checkin-pending')).toBeOnTheScreen();
  });

  it('lo que llega mientras se está en otra pestaña aparece al volver (se relee al recuperar el foco)', async () => {
    server = null;
    await openTab();
    expect(await screen.findByTestId('checkin-none')).toBeOnTheScreen();

    server = CHECKIN;
    await testRouter.navigate('/client');
    await waitFor(() => {
      expect(screen).toHavePathname('/client');
    });
    await testRouter.navigate('/client/check-in');

    expect(await screen.findByTestId('checkin-pending')).toBeOnTheScreen();
  });
});

describe('formulario del check-in (T7.9)', () => {
  it('enseña cada pregunta con el campo de su tipo', async () => {
    await openForm();

    expect(screen.getByRole('header', { name: `Check-in del ${TAB_DATE}` })).toBeOnTheScreen();
    // Escala del 1 al 10
    for (const value of [1, 5, 10]) {
      expect(screen.getByTestId(`checkin-q-energy-${String(value)}`)).toBeOnTheScreen();
    }
    expect(screen.getByText('Energía')).toBeOnTheScreen();
    // Número, con su unidad y su rango
    expect(screen.getByTestId('checkin-q-weight')).toBeOnTheScreen();
    expect(screen.getByText('Unidad: kg')).toBeOnTheScreen();
    expect(screen.getByText('Entre 30 y 200')).toBeOnTheScreen();
    // Sí / no
    expect(screen.getByText('¿Dormiste bien?')).toBeOnTheScreen();
    expect(screen.getByRole('radio', { name: 'Sí' })).toBeOnTheScreen();
    expect(screen.getByRole('radio', { name: 'No' })).toBeOnTheScreen();
    // Opción única, con su ayuda
    expect(screen.getByText('Cómo te has sentido')).toBeOnTheScreen();
    expect(screen.getByRole('radio', { name: 'Mal' })).toBeOnTheScreen();
    // Opción múltiple
    expect(screen.getByRole('checkbox', { name: 'B' })).toBeOnTheScreen();
    expect(screen.getByText(texts.form.multiple)).toBeOnTheScreen();
    // Texto, con su tope
    expect(screen.getByTestId('checkin-q-notes')).toBeOnTheScreen();
    expect(screen.getByText('Máximo 50 caracteres')).toBeOnTheScreen();
  });

  it('dice qué preguntas son obligatorias y cuáles opcionales', async () => {
    await openForm();

    expect(screen.getAllByText('Obligatoria')).toHaveLength(1);
    expect(screen.getAllByText('Opcional')).toHaveLength(5);
  });

  it('la opción elegida de la escala se anuncia como seleccionada', async () => {
    await openForm();

    await fireEvent.press(screen.getByTestId('checkin-q-energy-7'));

    // Cada botón dice la pregunta: al saltar de uno a otro, un «7» suelto no dice de qué.
    expect(
      screen.getByRole('radio', { name: 'Energía: 7 de 10', checked: true }),
    ).toBeOnTheScreen();
    expect(
      screen.getByRole('radio', { name: 'Energía: 8 de 10', checked: false }),
    ).toBeOnTheScreen();
  });

  it('el valor elegido de la escala se escribe junto a la pregunta', async () => {
    await openForm();
    expect(screen.queryByTestId('checkin-q-energy-chosen')).toBeNull();

    await fireEvent.press(screen.getByTestId('checkin-q-energy-7'));

    expect(screen.getByTestId('checkin-q-energy-chosen')).toHaveTextContent('7 de 10');
  });

  it('un número se ajusta con «−» y «+»: de uno en uno, o por décimas si lleva decimales', async () => {
    await openForm();
    const field = () => screen.getByTestId('checkin-q-weight');
    const plus = (step: string) =>
      fireEvent.press(screen.getByRole('button', { name: `Sumar ${step} a: Peso de hoy` }));

    // Vacío, el primer toque escribe el mínimo de la pregunta, y por debajo no baja.
    await plus('1');
    expect(field()).toHaveDisplayValue('30');
    expect(screen.getByTestId('checkin-q-weight-minus')).toBeDisabled();
    await plus('1');
    expect(field()).toHaveDisplayValue('31');

    await fireEvent.changeText(field(), '72,9');
    await plus('0,1');
    await plus('0,1');
    expect(field()).toHaveDisplayValue('73,1');
    await fireEvent.press(screen.getByRole('button', { name: 'Restar 0,1 a: Peso de hoy' }));
    expect(field()).toHaveDisplayValue('73,0');
    await fireEvent.changeText(field(), '200');
    expect(screen.getByTestId('checkin-q-weight-plus')).toBeDisabled();
  });

  it('enviar sin responder las obligatorias dice cuáles faltan y no envía nada', async () => {
    await openForm();

    await fireEvent.press(screen.getByTestId('checkin-send'));

    expect(await screen.findByText(texts.form.errors.required)).toBeOnTheScreen();
    expect(screen.getByText(texts.form.review)).toBeOnTheScreen();
    expect(repo.submit).not.toHaveBeenCalled();
    expect(screen).toHavePathname('/client/checkin/c-1');
  });

  it('un número fuera del rango o que no se lee se dice con su texto', async () => {
    await openForm();
    await fireEvent.press(screen.getByTestId('checkin-q-energy-5'));

    await fireEvent.changeText(screen.getByTestId('checkin-q-weight'), '20');
    await fireEvent.press(screen.getByTestId('checkin-send'));
    expect(await screen.findByText('El valor no puede ser menor que 30.')).toBeOnTheScreen();

    await fireEvent.changeText(screen.getByTestId('checkin-q-weight'), '250');
    await fireEvent.press(screen.getByTestId('checkin-send'));
    expect(await screen.findByText('El valor no puede ser mayor que 200.')).toBeOnTheScreen();

    await fireEvent.changeText(screen.getByTestId('checkin-q-weight'), 'mucho');
    await fireEvent.press(screen.getByTestId('checkin-send'));
    expect(await screen.findByText(texts.form.errors.numberInvalid)).toBeOnTheScreen();
    expect(repo.submit).not.toHaveBeenCalled();
  });

  it('con todo respondido guarda el envío con las respuestas, normalizadas y en orden, y vuelve a la pestaña', async () => {
    await openForm();
    await fillAll();

    await fireEvent.press(screen.getByTestId('checkin-send'));

    await waitFor(() => {
      expect(screen).toHavePathname('/client/check-in');
    });
    expect(repo.submit).toHaveBeenCalledTimes(1);
    expect(repo.submit).toHaveBeenCalledWith({
      clientId: 'cli-1',
      checkinId: 'c-1',
      answers: [
        { questionId: 'energy', value: 8 },
        { questionId: 'weight', value: 72.5 },
        { questionId: 'sleep', value: false },
        { questionId: 'mood', value: 'Bien' },
        { questionId: 'aches', value: ['A', 'C'] },
        { questionId: 'notes', value: 'Todo bien' },
      ],
      submittedAt: expect.any(String),
    });
    // La hora del toque (los temporizadores falsos avanzan un poco mientras se espera a la pantalla).
    const sent = repo.submit.mock.calls[0]?.[0].submittedAt ?? '';
    expect(Math.abs(Date.parse(sent) - NOW.getTime())).toBeLessThan(5000);
  });

  it('al enviarlo la pestaña ya no tiene check-in pendiente (sin esperar al servidor)', async () => {
    await openForm();
    await fillAll();

    await fireEvent.press(screen.getByTestId('checkin-send'));

    expect(await screen.findByTestId('checkin-none')).toBeOnTheScreen();
  });

  it('las opcionales sin responder no se envían', async () => {
    await openForm();
    await fireEvent.press(screen.getByTestId('checkin-q-energy-3'));

    await fireEvent.press(screen.getByTestId('checkin-send'));

    await waitFor(() => {
      expect(repo.submit).toHaveBeenCalledTimes(1);
    });
    expect(repo.submit).toHaveBeenCalledWith(
      expect.objectContaining({ answers: [{ questionId: 'energy', value: 3 }] }),
    );
  });

  it('en una opción múltiple se puede quitar una opción ya marcada', async () => {
    await openForm();
    await fireEvent.press(screen.getByTestId('checkin-q-energy-4'));
    await fireEvent.press(screen.getByTestId('checkin-q-aches-option-0'));
    await fireEvent.press(screen.getByTestId('checkin-q-aches-option-1'));
    await fireEvent.press(screen.getByTestId('checkin-q-aches-option-0'));

    await fireEvent.press(screen.getByTestId('checkin-send'));

    await waitFor(() => {
      expect(repo.submit).toHaveBeenCalledTimes(1);
    });
    expect(repo.submit).toHaveBeenCalledWith(
      expect.objectContaining({
        answers: [
          { questionId: 'energy', value: 4 },
          { questionId: 'aches', value: ['B'] },
        ],
      }),
    );
  });

  it('si el formulario es la primera pantalla (sin atrás, como al abrirlo desde un enlace), al enviar va a la pestaña', async () => {
    await openClient();
    await testRouter.replace('/client/checkin/c-1');
    await screen.findByTestId('checkin-send');
    await fireEvent.press(screen.getByTestId('checkin-q-energy-6'));

    await fireEvent.press(screen.getByTestId('checkin-send'));

    await waitFor(() => {
      expect(screen).toHavePathname('/client/check-in');
    });
    expect(repo.submit).toHaveBeenCalledTimes(1);
  });

  it('una pregunta opcional de una respuesta se puede dejar sin responder con «Borrar mi respuesta»', async () => {
    await openForm();
    expect(screen.queryByTestId('checkin-q-mood-clear')).toBeNull();
    await fireEvent.press(screen.getByTestId('checkin-q-mood-option-0'));
    await fireEvent.press(screen.getByTestId('checkin-q-energy-3'));

    await fireEvent.press(screen.getByTestId('checkin-q-mood-clear'));
    expect(screen.queryByTestId('checkin-q-mood-clear')).toBeNull();
    await fireEvent.press(screen.getByTestId('checkin-send'));

    await waitFor(() => {
      expect(repo.submit).toHaveBeenCalledTimes(1);
    });
    expect(repo.submit).toHaveBeenCalledWith(
      expect.objectContaining({ answers: [{ questionId: 'energy', value: 3 }] }),
    );
  });

  it('una obligatoria no ofrece borrar la respuesta', async () => {
    await openForm();

    await fireEvent.press(screen.getByTestId('checkin-q-energy-3'));

    expect(screen.queryByTestId('checkin-q-energy-clear')).toBeNull();
  });

  it('si no se pudo guardar, avisa con «Reintentar», conserva lo escrito y reintenta con lo mismo', async () => {
    repo.submit.mockRejectedValueOnce(new AppError('local_storage'));
    await openForm();
    await fillAll();

    await fireEvent.press(screen.getByTestId('checkin-send'));

    expect(await screen.findByText(errorsTexts.local_storage)).toBeOnTheScreen();
    expect(screen.getByTestId('checkin-q-weight')).toHaveDisplayValue('72,5');
    expect(screen).toHavePathname('/client/checkin/c-1');
    await fireEvent.press(
      within(screen.getByTestId('toast')).getByRole('button', { name: 'Reintentar' }),
    );

    await waitFor(() => {
      expect(repo.submit).toHaveBeenCalledTimes(2);
    });
    expect(repo.submit).toHaveBeenLastCalledWith(
      expect.objectContaining({
        checkinId: 'c-1',
        answers: expect.arrayContaining([{ questionId: 'weight', value: 72.5 }]),
      }),
    );
    await waitFor(() => {
      expect(screen).toHavePathname('/client/check-in');
    });
  });

  it('sin red se envía igual (se guarda en el dispositivo)', async () => {
    await openForm();
    onlineManager.setOnline(false);
    await fireEvent.press(screen.getByTestId('checkin-q-energy-6'));

    await fireEvent.press(screen.getByTestId('checkin-send'));

    await waitFor(() => {
      expect(screen).toHavePathname('/client/check-in');
    });
    expect(repo.submit).toHaveBeenCalledTimes(1);
  });

  it('un check-in que ya no es el pendiente lo dice y vuelve a la pestaña', async () => {
    server = { ...CHECKIN, id: 'c-2' };
    await openTab();
    await testRouter.navigate('/client/checkin/c-1');

    expect(await screen.findByTestId('checkin-gone')).toHaveTextContent(texts.form.gone);
    expect(screen.queryByTestId('checkin-send')).toBeNull();
    await fireEvent.press(screen.getByTestId('checkin-back'));
    await waitFor(() => {
      expect(screen).toHavePathname('/client/check-in');
    });
  });

  it('sin ningún check-in pendiente también lo dice', async () => {
    server = null;
    await openTab();
    await testRouter.navigate('/client/checkin/c-1');

    expect(await screen.findByTestId('checkin-gone')).toBeOnTheScreen();
  });

  it.each(['server', 'network'] as const)(
    'si antes no había ninguno y ahora no se puede leer (%s), dice el fallo y no que ya no está pendiente',
    async (code) => {
      server = null;
      await openTab();
      expect(await screen.findByTestId('checkin-none')).toBeOnTheScreen();
      onlineManager.setOnline(code !== 'network');
      repo.pending.mockRejectedValue(new AppError(code));

      await testRouter.navigate('/client/checkin/c-1');
      expect(screen.queryByTestId('checkin-gone')).toBeNull();
      await act(() => jest.advanceTimersByTimeAsync(30_000));

      expect(screen.queryByTestId('checkin-gone')).toBeNull();
      expect(screen.getAllByText(errorsTexts[code]).length).toBeGreaterThan(0);
      server = CHECKIN;
      onlineManager.setOnline(true);
      repo.pending.mockResolvedValue(CHECKIN);
      await fireEvent.press(screen.getAllByRole('button', { name: texts.form.retry })[0]!);
      expect(await screen.findByTestId('checkin-send')).toBeOnTheScreen();
    },
  );

  it('si no se puede leer, dice el fallo con su texto y «Reintentar»', async () => {
    repo.pending.mockRejectedValue(new AppError('server'));
    await openClient();
    await testRouter.navigate('/client/checkin/c-1');

    expect(await screen.findByText(errorsTexts.server)).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: texts.form.retry })).toBeOnTheScreen();
  });
});

describe('borrador del formulario (T7.9)', () => {
  it('lo escrito se recupera al volver a abrir el formulario', async () => {
    await openForm();
    await fireEvent.press(screen.getByTestId('checkin-q-energy-4'));
    await fireEvent.changeText(screen.getByTestId('checkin-q-weight'), '71,2');
    await fireEvent.press(screen.getByTestId('checkin-q-sleep-yes'));
    await fireEvent.press(screen.getByTestId('checkin-q-aches-option-1'));
    await fireEvent.changeText(screen.getByTestId('checkin-q-notes'), 'A medias');

    await testRouter.navigate('/client/check-in');
    await waitFor(() => {
      expect(screen).toHavePathname('/client/check-in');
    });
    await fireEvent.press(await screen.findByTestId('checkin-answer'));
    await screen.findByTestId('checkin-send');

    expect(screen.getByTestId('checkin-q-weight')).toHaveDisplayValue('71,2');
    expect(screen.getByTestId('checkin-q-notes')).toHaveDisplayValue('A medias');
    expect(
      screen.getByRole('radio', { name: 'Energía: 4 de 10', checked: true }),
    ).toBeOnTheScreen();
    expect(screen.getByRole('radio', { name: 'Sí' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'B' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'A' })).not.toBeChecked();
  });

  it('un formulario que no se ha tocado se abre vacío', async () => {
    await openForm();

    expect(screen.getByTestId('checkin-q-weight')).toHaveDisplayValue('');
    expect(screen.getByTestId('checkin-q-notes')).toHaveDisplayValue('');
    expect(screen.queryByRole('radio', { checked: true })).toBeNull();
  });

  it('tras enviarlo el borrador se borra: el siguiente check-in empieza vacío', async () => {
    await openForm();
    await fillAll();
    await fireEvent.press(screen.getByTestId('checkin-send'));
    await waitFor(() => {
      expect(screen).toHavePathname('/client/check-in');
    });

    server = { ...CHECKIN, id: 'c-2', dueOn: '2026-12-21' };
    await testRouter.navigate('/client');
    await waitFor(() => {
      expect(screen).toHavePathname('/client');
    });
    await testRouter.navigate('/client/check-in');
    expect(await screen.findByText('Tu check-in del 21 de diciembre de 2026')).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId('checkin-answer'));
    await waitFor(() => {
      expect(screen).toHavePathname('/client/checkin/c-2');
    });
    await screen.findByTestId('checkin-send');

    expect(screen.getByTestId('checkin-q-weight')).toHaveDisplayValue('');
    expect(screen.queryByRole('radio', { checked: true })).toBeNull();
  });
});
