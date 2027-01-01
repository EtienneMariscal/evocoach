import { onlineManager } from '@tanstack/react-query';
import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { testRouter } from 'expo-router/testing-library';

import '@/core/i18n';
// Se cargan aquí las secciones de `tracking` y de `workouts`: la primera prueba que llega a la pestaña las transformaría con la caché
// de Jest fría (el CI siempre empieza así) y pasaría de los 5 s de una prueba. Al recoger el fichero no hay límite por prueba.
import '@/features/tracking';
import '@/features/workouts';
import { AppError } from '@/core/errors';
import errorsTexts from '@/core/i18n/locales/es/errors.json';
import { formatLocalDay } from '@/core/utils/format-date';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useRecoveryStore } from '@/features/auth/hooks/recovery-store';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';
import { clientsRepository } from '@/features/clients/data/clients-repository';
import type { ClientSummary } from '@/features/clients/domain/client-list';
import { useToastStore } from '@/features/feedback/hooks/toast-store';
import { onboardingRepository } from '@/features/onboarding/data/onboarding-repository';
import { plansRepository } from '@/features/plans/data/plans-repository';
import { bodyMeasurementsRepository } from '@/features/tracking/data/body-measurements-repository';
import type { MeasurementEntry, MeasurementType } from '@/features/tracking/domain/measurements';
import type { WeightEntry } from '@/features/tracking/domain/weight';
import { workoutSessionsRepository } from '@/features/workouts/data/workout-sessions-repository';
import {
  WORKOUT_HISTORY_LIMIT,
  type WorkoutHistoryEntry,
} from '@/features/workouts/domain/history';
import { renderApp } from '@/testing/render-app';
import { mockNativeSettings } from '@/ui/test-utils';

jest.mock('@/features/clients/data/clients-repository', () => ({
  CLIENT_LIST_LIMIT: 500,
  clientsRepository: { list: jest.fn(), get: jest.fn() },
}));
jest.mock('@/features/plans/data/plans-repository', () => ({
  plansRepository: { list: jest.fn(), create: jest.fn() },
}));
jest.mock('@/features/tracking/data/body-measurements-repository', () => ({
  WEIGHT_HISTORY_LIMIT: 400,
  bodyMeasurementsRepository: {
    weightHistory: jest.fn(),
    saveWeight: jest.fn(),
    measurementHistory: jest.fn(),
    recentMeasurements: () => Promise.resolve([]),
    saveMeasurement: jest.fn(),
  },
}));
jest.mock('@/features/workouts/data/workout-sessions-repository', () => ({
  workoutSessionsRepository: { history: jest.fn(), completedDays: () => Promise.resolve([]) },
}));
jest.mock('@/features/workouts/data/routine-repository', () => ({
  routineRepository: { activeRoutine: () => Promise.resolve(null) },
}));
jest.mock('@/features/today/data/today-repository', () => ({
  todayRepository: { activeDiet: () => Promise.resolve(null) },
}));
jest.mock('@/features/today/data/meal-completions-repository', () => ({
  mealCompletionsRepository: { forPeriod: () => Promise.resolve([]) },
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
const body = jest.mocked(bodyMeasurementsRepository);
const sessions = jest.mocked(workoutSessionsRepository);
const onboarding = jest.mocked(onboardingRepository);

const NOW = new Date(2026, 11, 9, 12, 0, 0);
const RETRY = 'Reintentar';
const long = formatLocalDay;

const ANA: ClientSummary = {
  linkId: 'link-1',
  clientId: 'cli-1',
  fullName: 'Ana Pérez',
  startedAt: '2026-12-01T10:00:00Z',
};

const weight = (localDate: string, valueKg: number): WeightEntry => ({
  id: `w-${localDate}`,
  localDate,
  valueKg,
});
const measure = (type: MeasurementType, localDate: string, value: number): MeasurementEntry => ({
  id: `m-${type}-${localDate}`,
  type,
  localDate,
  value,
});
const workout = (
  id: string,
  overrides: Partial<WorkoutHistoryEntry> = {},
): WorkoutHistoryEntry => ({
  id,
  planDayId: 'd1',
  localDate: '2026-12-08',
  startedAt: '2026-12-08T09:00:00.000Z',
  finishedAt: '2026-12-08T09:45:00.000Z',
  setCount: 12,
  ...overrides,
});

/** Lo que «hay en el servidor» para este cliente: cada prueba lo cambia antes de abrir la pestaña. */
let weights: readonly WeightEntry[];
let measures: Partial<Record<MeasurementType, readonly MeasurementEntry[]>>;
let workouts: readonly WorkoutHistoryEntry[];

/** La ficha del cliente (en Resumen), como la vería un profesional con el alta completa. */
async function openClient(clientId = 'cli-1') {
  useSessionStore.getState().applySession(fakeAuthSession('pro-1'));
  onboarding.readState.mockResolvedValue({ completed: true, role: 'professional' });
  await renderApp('/professional');
  await waitFor(() => {
    expect(screen).toHavePathname('/professional');
  });
  // Un enlace en frío a una ruta de la zona pierde el destino (ADR 0017): se entra primero y se navega después.
  await testRouter.navigate(`/professional/client/${clientId}`);
  await screen.findByTestId('client-panel-summary');
}

/** La ficha del cliente, ya en la pestaña «Progreso». */
async function openTracking() {
  await openClient();
  await fireEvent.press(screen.getByTestId('client-tab-tracking'));
}

/** Sale de la ficha a otra pantalla de pila y vuelve: la ficha recupera el foco sin desmontarse. */
async function leaveAndComeBack() {
  await testRouter.navigate('/professional/plan/new');
  await waitFor(() => {
    expect(screen).toHavePathname('/professional/plan/new');
  });
  await testRouter.back();
  await waitFor(() => {
    expect(screen).toHavePathname('/professional/client/cli-1');
  });
}

beforeEach(() => {
  jest.useFakeTimers({ now: NOW });
  mockNativeSettings();
  weights = [];
  measures = {};
  workouts = [];
  clients.list.mockReset().mockResolvedValue([ANA]);
  clients.get.mockReset().mockResolvedValue(ANA);
  plans.list.mockReset().mockResolvedValue([]);
  body.weightHistory.mockReset().mockImplementation(() => Promise.resolve(weights));
  body.measurementHistory
    .mockReset()
    .mockImplementation((_clientId, type) => Promise.resolve(measures[type] ?? []));
  sessions.history.mockReset().mockImplementation(() => Promise.resolve(workouts));
  onboarding.readState.mockReset();
  useSessionStore.setState(LOADING_SESSION);
  useRecoveryStore.setState({ pending: false });
  useToastStore.setState({ toast: null });
});

afterEach(() => {
  jest.restoreAllMocks();
  onlineManager.setOnline(true);
});

describe('la pestaña «Progreso» de la ficha (T5.10)', () => {
  it('lee el seguimiento del CLIENTE por su id; el detalle de medidas y entrenos, solo al abrir la pestaña', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('pro-1'));
    onboarding.readState.mockResolvedValue({ completed: true, role: 'professional' });
    await renderApp('/professional');
    await waitFor(() => {
      expect(screen).toHavePathname('/professional');
    });
    await testRouter.navigate('/professional/client/cli-1');
    await screen.findByTestId('client-panel-summary');
    expect(body.measurementHistory).not.toHaveBeenCalled();
    expect(sessions.history).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByTestId('client-tab-tracking'));

    expect(await screen.findByTestId('client-panel-tracking')).toBeOnTheScreen();
    await waitFor(() => {
      expect(body.weightHistory).toHaveBeenCalledWith('cli-1');
    });
    // La cintura es la medida con la que abre; el id es el del cliente, no el de la sesión del profesional.
    expect(body.measurementHistory).toHaveBeenCalledWith('cli-1', 'waist');
    expect(sessions.history).toHaveBeenCalledWith('cli-1');
    expect(body.weightHistory).not.toHaveBeenCalledWith('pro-1');
    expect(screen.queryByTestId('client-panel-summary')).toBeNull();
  });

  it('es solo lectura: no hay botones de registrar peso ni medidas', async () => {
    weights = [weight('2026-12-08', 72.4)];

    await openTracking();

    expect(await screen.findByTestId('client-weight-latest')).toBeOnTheScreen();
    expect(screen.queryByTestId('weight-add')).toBeNull();
    expect(screen.queryByTestId('measurement-add')).toBeNull();
  });

  it('sin vínculo activo (el cliente no sale) no se lee nada de su seguimiento', async () => {
    clients.get.mockResolvedValue(null);
    useSessionStore.getState().applySession(fakeAuthSession('pro-1'));
    onboarding.readState.mockResolvedValue({ completed: true, role: 'professional' });
    await renderApp('/professional');
    await waitFor(() => {
      expect(screen).toHavePathname('/professional');
    });

    await testRouter.navigate('/professional/client/ajeno');

    expect(
      await screen.findByText('Este cliente no existe o ya no es tu cliente.'),
    ).toBeOnTheScreen();
    expect(screen.queryByTestId('client-tab-tracking')).toBeNull();
    expect(body.weightHistory).not.toHaveBeenCalled();
    expect(body.measurementHistory).not.toHaveBeenCalled();
    expect(sessions.history).not.toHaveBeenCalled();
  });
});

describe('el peso del cliente', () => {
  it('enseña su último valor, el día y lo que cambió, con la gráfica', async () => {
    weights = [weight('2026-12-01', 73), weight('2026-12-05', 72.4), weight('2026-12-09', 71.9)];

    await openTracking();

    await screen.findByTestId('client-weight-latest');
    const card = screen.getByTestId('client-weight');
    expect(within(card).getByText('Peso')).toBeOnTheScreen();
    expect(within(card).getByText('Último peso')).toBeOnTheScreen();
    expect(screen.getByTestId('client-weight-latest')).toHaveTextContent('71,9 kg');
    // El día del último peso, bajo el valor, y el mismo día al final de la gráfica.
    expect(within(card).getAllByText(long('2026-12-09'))).toHaveLength(2);
    // Dicho de quien lo mira («ha bajado»), no de quien se pesa («has bajado»).
    expect(screen.getByTestId('client-weight-change')).toHaveTextContent(
      `Ha bajado 0,5 kg desde el ${long('2026-12-05')}.`,
    );
    const chart = screen.getByTestId('client-weight-chart');
    expect(chart).toHaveAccessibleName(
      `Gráfica de su peso del ${long('2026-12-01')} al ${long('2026-12-09')}: de 73 kg a 71,9 kg, con un mínimo de 71,9 kg y un máximo de 73 kg. La media de 7 días pasa de 73 kg a 72,15 kg.`,
    );
    expect(screen.getByTestId('client-weight-average')).toHaveTextContent(
      'Media de 7 días: 72,15 kg',
    );
    expect(chart.props.accessibilityRole).toBe('image');
    expect(within(chart).getByText('Entre 71,9 y 73 kg')).toBeOnTheScreen();
    // La gráfica del propio cliente (otra pantalla) no se pinta aquí.
    expect(screen.queryByTestId('weight-chart')).toBeNull();
  });

  it.each([
    ['sube', 72.4, 72.9, 'Ha subido 0,5 kg'],
    ['no cambia', 72.4, 72.4, 'Sin cambios'],
  ])('si el peso %s, lo dice en palabras', async (_name, before, now, expected) => {
    weights = [weight('2026-12-05', before), weight('2026-12-09', now)];

    await openTracking();

    expect(await screen.findByTestId('client-weight-change')).toHaveTextContent(
      `${expected} desde el ${long('2026-12-05')}.`,
    );
  });

  it('con un solo registro enseña el valor, sin cambio ni gráfica', async () => {
    weights = [weight('2026-12-08', 72.4)];

    await openTracking();

    expect(await screen.findByTestId('client-weight-latest')).toHaveTextContent('72,4 kg');
    expect(screen.queryByTestId('client-weight-change')).toBeNull();
    expect(screen.queryByTestId('client-weight-chart')).toBeNull();
  });

  it('si aún no ha registrado ninguno, lo dice, sin gráfica', async () => {
    await openTracking();

    expect(await screen.findByTestId('client-weight-empty')).toHaveTextContent(
      'Aún no ha registrado su peso.',
    );
    expect(screen.queryByTestId('client-weight-latest')).toBeNull();
    expect(screen.queryByTestId('client-weight-chart')).toBeNull();
  });
});

describe('las medidas del cliente', () => {
  it('abre con la cintura: su última medida, lo que cambió y la gráfica', async () => {
    measures = {
      waist: [measure('waist', '2026-12-02', 83), measure('waist', '2026-12-09', 81.5)],
    };

    await openTracking();

    const card = await screen.findByTestId('client-measurements');
    expect(within(card).getByText('Medidas')).toBeOnTheScreen();
    expect(await screen.findByTestId('client-measurement-latest')).toHaveTextContent('81,5 cm');
    expect(within(card).getByText('Última medida')).toBeOnTheScreen();
    // El día de la última medida, bajo el valor, y el mismo día al final de la gráfica.
    expect(within(card).getAllByText(long('2026-12-09'))).toHaveLength(2);
    expect(screen.getByTestId('client-measurement-change')).toHaveTextContent(
      `Ha bajado 1,5 cm desde el ${long('2026-12-02')}.`,
    );
    const chart = screen.getByTestId('client-measurement-chart');
    expect(chart).toHaveAccessibleName(
      `Gráfica de Cintura del ${long('2026-12-02')} al ${long('2026-12-09')}: de 83 cm a 81,5 cm, con un mínimo de 81,5 cm y un máximo de 83 cm.`,
    );
    expect(within(chart).getByText('Entre 81,5 cm y 83 cm')).toBeOnTheScreen();
    expect(
      within(card).getByRole('button', { name: 'Cintura, medida seleccionada' }),
    ).toBeOnTheScreen();
  });

  it('elegir otro tipo lee ESE tipo del cliente y enseña lo suyo', async () => {
    measures = {
      waist: [measure('waist', '2026-12-09', 81.5)],
      hip: [measure('hip', '2026-12-03', 99), measure('hip', '2026-12-09', 99.5)],
    };
    await openTracking();
    await screen.findByTestId('client-measurement-latest');

    await fireEvent.press(screen.getByTestId('measurement-type-hip'));

    await waitFor(() => {
      expect(body.measurementHistory).toHaveBeenCalledWith('cli-1', 'hip');
    });
    await waitFor(() => {
      expect(screen.getByTestId('client-measurement-latest')).toHaveTextContent('99,5 cm');
    });
    expect(screen.getByTestId('client-measurement-change')).toHaveTextContent(
      `Ha subido 0,5 cm desde el ${long('2026-12-03')}.`,
    );
    expect(screen.getByRole('button', { name: 'Cadera, medida seleccionada' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Cintura' })).toBeOnTheScreen();
  });

  it('la grasa corporal se mide en %, y sus cambios en «puntos»', async () => {
    measures = {
      body_fat_pct: [
        measure('body_fat_pct', '2026-12-02', 21),
        measure('body_fat_pct', '2026-12-09', 20.5),
      ],
    };
    await openTracking();
    // Abre con la cintura, de la que no hay nada: la grasa se lee al elegirla.
    await screen.findByTestId('client-measurement-empty');

    await fireEvent.press(screen.getByTestId('measurement-type-body_fat_pct'));

    await waitFor(() => {
      expect(screen.getByTestId('client-measurement-latest')).toHaveTextContent('20,5 %');
    });
    expect(screen.getByTestId('client-measurement-change')).toHaveTextContent(
      `Ha bajado 0,5 puntos desde el ${long('2026-12-02')}.`,
    );
    expect(
      within(screen.getByTestId('client-measurement-chart')).getByText('Entre 20,5 % y 21 %'),
    ).toBeOnTheScreen();
  });

  it('una medida que no ha registrado lo dice, sin gráfica', async () => {
    await openTracking();

    expect(await screen.findByTestId('client-measurement-empty')).toHaveTextContent(
      'Aún no ha registrado esta medida.',
    );
    expect(screen.queryByTestId('client-measurement-latest')).toBeNull();
    expect(screen.queryByTestId('client-measurement-chart')).toBeNull();
  });

  it('con un solo registro del tipo enseña la medida, sin cambio ni gráfica', async () => {
    measures = { waist: [measure('waist', '2026-12-09', 81.5)] };

    await openTracking();

    expect(await screen.findByTestId('client-measurement-latest')).toHaveTextContent('81,5 cm');
    expect(screen.queryByTestId('client-measurement-change')).toBeNull();
    expect(screen.queryByTestId('client-measurement-chart')).toBeNull();
  });

  it('sin cambios lo dice, y el selector sigue ahí mientras se lee otro tipo', async () => {
    measures = {
      waist: [measure('waist', '2026-12-02', 81.5), measure('waist', '2026-12-09', 81.5)],
    };
    await openTracking();
    expect(await screen.findByTestId('client-measurement-change')).toHaveTextContent(
      `Sin cambios desde el ${long('2026-12-02')}.`,
    );
    body.measurementHistory.mockImplementation(() => new Promise(() => undefined));

    await fireEvent.press(screen.getByTestId('measurement-type-chest'));

    expect(await screen.findByText('Cargando las medidas…')).toBeOnTheScreen();
    // El selector no se vuelve a montar: se puede elegir otro tipo sin esperar al anterior.
    expect(screen.getByRole('button', { name: 'Pecho, medida seleccionada' })).toBeOnTheScreen();
    expect(screen.queryByTestId('client-measurement-latest')).toBeNull();
  });
});

describe('los entrenos del cliente', () => {
  const NEWEST = workout('h-new', {
    localDate: '2026-12-09',
    startedAt: '2026-12-09T08:00:00.000Z',
    finishedAt: '2026-12-09T09:30:00.000Z',
    setCount: 1,
  });
  const MIDDLE = workout('h-mid');
  const OLDEST = workout('h-old', { localDate: '2026-12-01', setCount: 8 });

  const row = (id: string) => screen.getByTestId(`client-workout-row-${id}`);

  it('enseña los terminados del más reciente al más antiguo, con día, duración y series', async () => {
    workouts = [OLDEST, NEWEST, MIDDLE];

    await openTracking();

    const card = await screen.findByTestId('client-workouts');
    expect(within(card).getByText('Entrenos')).toBeOnTheScreen();
    expect(await screen.findByTestId('client-workouts-count')).toHaveTextContent(
      '3 entrenos terminados',
    );
    const ids = screen
      .getAllByTestId(/^client-workout-row-/)
      .map((node) => node.props.testID as string);
    expect(ids).toEqual([
      'client-workout-row-h-new',
      'client-workout-row-h-mid',
      'client-workout-row-h-old',
    ]);
    expect(within(row('h-new')).getByText(long('2026-12-09'))).toBeOnTheScreen();
    expect(within(row('h-new')).getByText('1 h 30 min · 1 serie')).toBeOnTheScreen();
    expect(within(row('h-mid')).getByText('45 minutos · 12 series')).toBeOnTheScreen();
    expect(within(row('h-old')).getByText(long('2026-12-01'))).toBeOnTheScreen();
  });

  it('las filas son solo informativas: no se abren (el resumen es del cliente)', async () => {
    workouts = [MIDDLE];

    await openTracking();

    await screen.findByTestId('client-workout-row-h-mid');
    expect(screen.queryByRole('button', { name: /minutos/ })).toBeNull();
  });

  it('un entreno sin horas legibles enseña solo sus series', async () => {
    workouts = [workout('h-nodur', { startedAt: null, finishedAt: null, setCount: 5 })];

    await openTracking();

    expect(
      await within(await screen.findByTestId('client-workout-row-h-nodur')).findByText('5 series'),
    ).toBeOnTheScreen();
    expect(screen.queryByText(/ · 5 series/)).toBeNull();
  });

  it('si aún no ha terminado ninguno, lo dice', async () => {
    await openTracking();

    expect(await screen.findByTestId('client-workouts-empty')).toHaveTextContent(
      'Aún no ha terminado ningún entreno.',
    );
    expect(screen.queryByTestId('client-workouts-count')).toBeNull();
    expect(screen.queryByTestId('client-workouts-more')).toBeNull();
  });

  it('enseña diez a la vez y «Ver más entrenos» enseña otros diez, hasta que no quedan', async () => {
    workouts = Array.from({ length: 25 }, (_value, index) =>
      workout(`h-${String(index).padStart(2, '0')}`, {
        // Del 30 de noviembre hacia atrás: así el orden por día es el de la lista.
        localDate: `2026-11-${String(30 - index).padStart(2, '0')}`,
      }),
    );
    await openTracking();
    await screen.findByTestId('client-workouts-count');
    expect(screen.getByTestId('client-workouts-count')).toHaveTextContent('25 entrenos terminados');
    expect(screen.getAllByTestId(/^client-workout-row-/)).toHaveLength(10);

    await fireEvent.press(screen.getByTestId('client-workouts-more'));
    expect(screen.getAllByTestId(/^client-workout-row-/)).toHaveLength(20);
    expect(screen.getByTestId('client-workouts-more')).toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId('client-workouts-more'));
    expect(screen.getAllByTestId(/^client-workout-row-/)).toHaveLength(25);
    expect(screen.queryByTestId('client-workouts-more')).toBeNull();
    // Siguen del más reciente al más antiguo.
    expect(screen.getAllByTestId(/^client-workout-row-/)[0]?.props.testID).toBe(
      'client-workout-row-h-00',
    );
  });

  it('con exactamente diez no ofrece «Ver más entrenos»', async () => {
    workouts = Array.from({ length: 10 }, (_value, index) => workout(`h-${String(index)}`));

    await openTracking();

    await screen.findByTestId('client-workouts-count');
    expect(screen.getAllByTestId(/^client-workout-row-/)).toHaveLength(10);
    expect(screen.queryByTestId('client-workouts-more')).toBeNull();
  });

  it('al llegar al tope de lo que se lee avisa de que puede haber más antiguos', async () => {
    workouts = Array.from({ length: WORKOUT_HISTORY_LIMIT }, (_value, index) =>
      workout(`h-${String(index)}`),
    );

    await openTracking();

    expect(await screen.findByTestId('client-workouts-count')).toHaveTextContent(
      `Se enseñan los ${String(WORKOUT_HISTORY_LIMIT)} entrenos más recientes.`,
    );
  });
});

/** Las tres lecturas: cada sección carga, falla y se avisa por su cuenta. */
type Section = {
  readonly name: string;
  readonly testID: string;
  readonly loading: string;
  /** La lectura del repositorio que alimenta la sección. */
  readonly read: () => jest.Mock;
};

const SECTIONS: readonly Section[] = [
  {
    name: 'el peso',
    testID: 'client-weight',
    loading: 'Cargando el peso…',
    read: () => body.weightHistory,
  },
  {
    name: 'las medidas',
    testID: 'client-measurements',
    loading: 'Cargando las medidas…',
    read: () => body.measurementHistory,
  },
  {
    name: 'los entrenos',
    testID: 'client-workouts',
    loading: 'Cargando los entrenos…',
    read: () => sessions.history,
  },
];

describe.each(SECTIONS)('cuando falla la lectura de $name', (section) => {
  it('mientras lee dice que carga', async () => {
    section.read().mockImplementation(() => new Promise(() => undefined));

    await openTracking();

    expect(await screen.findByText(section.loading)).toBeOnTheScreen();
  });

  it('dice por qué con el texto de su código, «Reintentar» lo vuelve a pedir y las otras secciones siguen', async () => {
    // Falla siempre hasta que se pulsa: el resumen de la ficha ya lee el peso antes de abrir la pestaña.
    const read = section.read().getMockImplementation();
    section.read().mockRejectedValue(new AppError('forbidden'));

    await openTracking();

    const card = await screen.findByTestId(section.testID);
    expect(await within(card).findByText(errorsTexts.forbidden)).toBeOnTheScreen();
    expect(within(card).getByRole('alert')).toBeOnTheScreen();
    // Sin lectura el fallo se ve en la propia sección: no hace falta, ni se repite, un aviso.
    expect(screen.queryByTestId('toast')).toBeNull();
    // Lo demás se pinta con normalidad: un fallo no esconde las otras dos secciones.
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(screen.queryByText(section.loading)).toBeNull();
    section.read().mockImplementation(read as never);
    await fireEvent.press(within(card).getByRole('button', { name: RETRY }));

    await waitFor(() => {
      expect(within(screen.getByTestId(section.testID)).queryByRole('alert')).toBeNull();
    });
    expect(section.read().mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(screen.queryByText(errorsTexts.forbidden)).toBeNull();
  });

  it('un refresco que falla con lo ya leído lo deja y avisa, y el aviso deja reintentar', async () => {
    weights = [weight('2026-12-08', 72.4)];
    measures = { waist: [measure('waist', '2026-12-09', 81.5)] };
    workouts = [workout('h-mid')];
    await openTracking();
    await screen.findByTestId('client-workout-row-h-mid');
    await screen.findByTestId('client-weight-latest');
    await screen.findByTestId('client-measurement-latest');
    section.read().mockRejectedValueOnce(new AppError('server'));
    const reads = section.read().mock.calls.length;

    await leaveAndComeBack();

    expect(await screen.findByText(errorsTexts.server)).toBeOnTheScreen();
    // Lo ya leído se queda (obsoleto): no se cambia por un error.
    expect(screen.getByTestId('client-weight-latest')).toBeOnTheScreen();
    expect(screen.getByTestId('client-measurement-latest')).toBeOnTheScreen();
    expect(screen.getByTestId('client-workout-row-h-mid')).toBeOnTheScreen();
    const afterRefresh = section.read().mock.calls.length;
    expect(afterRefresh).toBeGreaterThan(reads);
    await fireEvent.press(within(screen.getByTestId('toast')).getByRole('button', { name: RETRY }));
    await waitFor(() => {
      expect(section.read().mock.calls.length).toBeGreaterThan(afterRefresh);
    });
    expect(screen.getByTestId('client-weight-latest')).toBeOnTheScreen();
  });
});

describe('sin red y al recuperar el foco', () => {
  it('sin red lo dice como «sin conexión» en cada sección, nunca como «cargando»', async () => {
    for (const read of [body.weightHistory, body.measurementHistory, sessions.history]) {
      read.mockRejectedValue(new AppError('network'));
    }
    // La ficha se abre con red (si no, la app no llega a su zona) y la red se va justo antes de abrir la pestaña.
    await openClient();
    onlineManager.setOnline(false);
    await fireEvent.press(screen.getByTestId('client-tab-tracking'));

    await waitFor(() => {
      expect(screen.getAllByText(errorsTexts.network)).toHaveLength(3);
    });
    expect(screen.queryByText('Cargando el peso…')).toBeNull();
    expect(screen.queryByText('Cargando las medidas…')).toBeNull();
    expect(screen.queryByText('Cargando los entrenos…')).toBeNull();
    expect(screen.getAllByRole('button', { name: RETRY })).toHaveLength(3);
  });

  it('vuelve a leer peso, medidas y entrenos del cliente al recuperar el foco la ficha', async () => {
    weights = [weight('2026-12-08', 72.4)];
    measures = { waist: [measure('waist', '2026-12-08', 82)] };
    workouts = [workout('h-mid')];
    await openTracking();
    await screen.findByTestId('client-weight-latest');
    await screen.findByTestId('client-measurement-latest');
    await screen.findByTestId('client-workout-row-h-mid');
    const reads = {
      weight: body.weightHistory.mock.calls.length,
      measure: body.measurementHistory.mock.calls.length,
      workouts: sessions.history.mock.calls.length,
    };
    weights = [weight('2026-12-09', 71.9), weight('2026-12-08', 72.4)];
    measures = {
      waist: [measure('waist', '2026-12-09', 81.5), measure('waist', '2026-12-08', 82)],
    };
    workouts = [workout('h-new', { localDate: '2026-12-09' }), workout('h-mid')];

    await leaveAndComeBack();

    await waitFor(() => {
      expect(body.weightHistory.mock.calls.length).toBeGreaterThan(reads.weight);
    });
    expect(body.measurementHistory.mock.calls.length).toBeGreaterThan(reads.measure);
    expect(sessions.history.mock.calls.length).toBeGreaterThan(reads.workouts);
    expect(await screen.findByTestId('client-workout-row-h-new')).toBeOnTheScreen();
    await waitFor(() => {
      expect(screen.getByTestId('client-weight-latest')).toHaveTextContent('71,9 kg');
    });
    expect(screen.getByTestId('client-measurement-latest')).toHaveTextContent('81,5 cm');
  });
});
