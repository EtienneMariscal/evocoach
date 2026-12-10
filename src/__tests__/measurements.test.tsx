import { onlineManager } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { testRouter } from 'expo-router/testing-library';

import '@/core/i18n';
// Se cargan aquí `react-native-svg` y las pantallas de `tracking`: la primera prueba que llega a «Progreso» las transformaría con la
// caché de Jest fría (el CI siempre empieza así) y pasaría de los 5 s de una prueba. Al recoger el fichero no hay límite por prueba.
import '@/features/tracking';
import { AppError } from '@/core/errors';
import type * as OfflineModule from '@/core/offline';
import { hasPendingSyncWrites } from '@/core/offline';
import errorsTexts from '@/core/i18n/locales/es/errors.json';
import trackingTexts from '@/core/i18n/locales/es/tracking.json';
import { formatLongDate } from '@/core/utils/format-date';
import { localDateToDate } from '@/core/utils/local-date';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useRecoveryStore } from '@/features/auth/hooks/recovery-store';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';
import { useToastStore } from '@/features/feedback/hooks/toast-store';
import { linksRepository } from '@/features/links/data/links-repository';
import { onboardingRepository } from '@/features/onboarding/data/onboarding-repository';
import { todayRepository } from '@/features/today/data/today-repository';
import { bodyMeasurementsRepository } from '@/features/tracking/data/body-measurements-repository';
import {
  sortMeasurementEntries,
  type MeasurementEntry,
  type MeasurementType,
} from '@/features/tracking/domain/measurements';
import { renderApp } from '@/testing/render-app';
import { flat, mockNativeSettings } from '@/ui/test-utils';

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
// Lo único de la cola que usan estas pantallas es saber si queda algo por enviar (para no releer encima de un guardado).
jest.mock('@/core/offline', () => ({
  ...jest.requireActual<typeof OfflineModule>('@/core/offline'),
  hasPendingSyncWrites: jest.fn(),
}));
const pendingWrites = jest.mocked(hasPendingSyncWrites);

jest.mock('@/features/tracking/data/body-measurements-repository', () => ({
  WEIGHT_HISTORY_LIMIT: 400,
  MEASUREMENT_HISTORY_LIMIT: 400,
  bodyMeasurementsRepository: {
    weightHistory: jest.fn(),
    saveWeight: jest.fn(),
    measurementHistory: jest.fn(),
    saveMeasurement: jest.fn(),
  },
}));

const onboarding = jest.mocked(onboardingRepository);
const links = jest.mocked(linksRepository);
const today = jest.mocked(todayRepository);
const repo = jest.mocked(bodyMeasurementsRepository);
const texts = trackingTexts.measurements;

/** El reloj fijo: el miércoles 9 de diciembre de 2026 a mediodía. Las pruebas no dependen del día en que se ejecutan. */
const NOW = new Date(2026, 11, 9, 12, 0, 0);
const TODAY = '2026-12-09';
const TODAY_INPUT = '09/12/2026';

const entry = (type: MeasurementType, localDate: string, value: number): MeasurementEntry => ({
  id: `${type}-${localDate}`,
  type,
  localDate,
  value,
});

const long = (localDate: string) => formatLongDate(localDateToDate(localDate) ?? NOW);

/** El «servidor»: guarda lo que se le escribe y lo devuelve al releer, para comprobar el estado final y no solo las llamadas. */
let server: readonly MeasurementEntry[];

/** Abre la zona del cliente («Hoy») como la vería quien tiene el alta completa. */
async function openClient() {
  useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
  onboarding.readState.mockResolvedValue({ completed: true, role: 'client' });
  await renderApp('/client');
  await waitFor(() => {
    expect(screen).toHavePathname('/client');
  });
}

/** Abre «Progreso» (la pestaña) desde «Hoy»: empieza en la sección del peso. */
async function openProgress() {
  await openClient();
  await testRouter.navigate('/client/progress');
  await waitFor(() => {
    expect(screen).toHavePathname('/client/progress');
  });
}

/** Abre la sección «Medidas» de «Progreso». */
async function openMeasurements() {
  await openProgress();
  await fireEvent.press(await screen.findByTestId('progress-section-measurements'));
  await screen.findByTestId('measurement-add');
}

/** Elige un tipo en el selector de la sección «Medidas». */
async function pickType(type: MeasurementType) {
  await fireEvent.press(screen.getByTestId(`measurement-type-${type}`));
}

/** Abre el formulario desde la sección «Medidas», con el tipo que se esté viendo. */
async function openForm(type?: MeasurementType) {
  await openMeasurements();
  if (type !== undefined) {
    await pickType(type);
  }
  await fireEvent.press(screen.getByTestId('measurement-add'));
  await waitFor(() => {
    expect(screen).toHavePathname('/client/measurements/new');
  });
  await screen.findByTestId('measurement-value');
}

async function fill(value: string, date?: string) {
  await fireEvent.changeText(screen.getByTestId('measurement-value'), value);
  if (date !== undefined) {
    await fireEvent.changeText(screen.getByTestId('measurement-date'), date);
  }
}

async function chooseFormType(type: MeasurementType) {
  await fireEvent.press(screen.getByTestId(`measurement-form-type-${type}`));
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
  server = [];
  repo.weightHistory.mockReset().mockResolvedValue([]);
  repo.saveWeight.mockReset().mockResolvedValue(undefined);
  repo.measurementHistory
    .mockReset()
    .mockImplementation((_userId, type) =>
      Promise.resolve(server.filter((item) => item.type === type)),
    );
  repo.saveMeasurement.mockReset().mockImplementation((input) => {
    server = sortMeasurementEntries([
      ...server.filter((item) => !(item.type === input.type && item.localDate === input.localDate)),
      { id: input.id, type: input.type, localDate: input.localDate, value: input.value },
    ]);
    return Promise.resolve();
  });
  useSessionStore.setState(LOADING_SESSION);
  useRecoveryStore.setState({ pending: false });
  useToastStore.setState({ toast: null });
});

/** El color de fondo de un botón (el relleno del seleccionado es otro que el del resto: el estado no va solo en el nombre). */
const fillOf = (testID: string) => flat(screen.getByTestId(testID).props.style).backgroundColor;

describe('«Progreso» · el selector de sección (T5.7)', () => {
  it('abre en «Peso», con esa sección marcada como seleccionada', async () => {
    await openProgress();

    expect(await screen.findByTestId('weight-add')).toBeOnTheScreen();
    expect(screen.queryByTestId('measurement-add')).toBeNull();
    expect(screen.getByTestId('progress-section-weight')).toHaveAccessibleName(
      'Peso, seleccionado',
    );
    expect(screen.getByTestId('progress-section-measurements')).toHaveAccessibleName('Medidas');
    expect(fillOf('progress-section-weight')).not.toBe(fillOf('progress-section-measurements'));
    expect(repo.measurementHistory).not.toHaveBeenCalled();
  });

  it('«Medidas» enseña las medidas y «Peso» vuelve al peso, y cada una dice cuál está seleccionada', async () => {
    await openMeasurements();

    expect(screen.queryByTestId('weight-add')).toBeNull();
    expect(screen.getByTestId('progress-section-measurements')).toHaveAccessibleName(
      'Medidas, seleccionado',
    );
    expect(screen.getByTestId('progress-section-weight')).toHaveAccessibleName('Peso');

    await fireEvent.press(screen.getByTestId('progress-section-weight'));

    expect(await screen.findByTestId('weight-add')).toBeOnTheScreen();
    expect(screen.queryByTestId('measurement-add')).toBeNull();
  });
});

describe('«Progreso» · las medidas (T5.7)', () => {
  it('empieza por la cintura y pide su historial para el propio cliente', async () => {
    await openMeasurements();

    await screen.findByTestId('measurement-empty');
    expect(repo.measurementHistory).toHaveBeenCalledWith('cli-1', 'waist');
    expect(screen.getByTestId('measurement-type-waist')).toHaveAccessibleName(
      'Cintura, medida seleccionada',
    );
  });

  it('enseña un botón por tipo, con su nombre', async () => {
    await openMeasurements();

    for (const [type, name] of [
      ['waist', 'Cintura'],
      ['hip', 'Cadera'],
      ['chest', 'Pecho'],
      ['arm', 'Brazo'],
      ['thigh', 'Muslo'],
      ['body_fat_pct', '% de grasa'],
    ] as const) {
      const button = screen.getByTestId(`measurement-type-${type}`);
      expect(button).toBeOnTheScreen();
      expect(within(button).getByText(name)).toBeOnTheScreen();
    }
    expect(screen.queryByTestId('measurement-type-weight')).toBeNull();
  });

  it('sin medidas del tipo invita a registrar la primera y no pinta historial', async () => {
    await openMeasurements();

    expect(await screen.findByText(texts.empty.title)).toBeOnTheScreen();
    expect(screen.getByText(texts.empty.description)).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: texts.add })).toBeOnTheScreen();
    expect(screen.queryByText(texts.history.title)).toBeNull();
  });

  it('mientras lee dice que carga, sin enseñar «sin medidas»', async () => {
    let resolve: (entries: readonly MeasurementEntry[]) => void = () => undefined;
    repo.measurementHistory.mockReturnValue(
      new Promise<readonly MeasurementEntry[]>((done) => {
        resolve = done;
      }),
    );

    await openProgress();
    await fireEvent.press(await screen.findByTestId('progress-section-measurements'));

    expect(await screen.findByText(texts.loading)).toBeOnTheScreen();
    expect(screen.queryByTestId('measurement-empty')).toBeNull();
    // El selector y el botón de registrar están ya, mientras se lee.
    expect(screen.getByTestId('measurement-type-hip')).toBeOnTheScreen();
    expect(screen.getByTestId('measurement-add')).toBeOnTheScreen();
    resolve([]);
    expect(await screen.findByTestId('measurement-empty')).toBeOnTheScreen();
    expect(screen.queryByText(texts.loading)).toBeNull();
  });

  it('con medidas enseña la última con su unidad, lo que cambió desde la anterior y el historial del más reciente al más antiguo', async () => {
    server = [
      entry('waist', '2026-11-20', 84),
      entry('waist', '2026-12-08', 80.4),
      entry('waist', '2026-12-02', 81),
    ];

    await openMeasurements();

    const latest = await screen.findByTestId('measurement-latest');
    expect(within(latest).getByText(texts.latest.label)).toBeOnTheScreen();
    expect(within(latest).getByText('80,4 cm')).toBeOnTheScreen();
    expect(within(latest).getByText(long('2026-12-08'))).toBeOnTheScreen();
    expect(screen.getByTestId('measurement-change')).toHaveTextContent(
      `Ha bajado 0,6 cm desde el ${long('2026-12-02')}.`,
    );
    expect(screen.getByText(texts.history.title)).toBeOnTheScreen();
    expect(screen.getAllByTestId(/^measurement-row-/).map((row) => row.props.testID)).toEqual([
      'measurement-row-2026-12-08',
      'measurement-row-2026-12-02',
      'measurement-row-2026-11-20',
    ]);
    expect(
      within(screen.getByTestId('measurement-row-2026-11-20')).getByText('84 cm'),
    ).toBeOnTheScreen();
    expect(
      within(screen.getByTestId('measurement-row-2026-11-20')).getByText(long('2026-11-20')),
    ).toBeOnTheScreen();
  });

  it('un aumento dice «subido» y el mismo valor dice «sin cambios»', async () => {
    server = [entry('waist', '2026-12-02', 80), entry('waist', '2026-12-08', 81.5)];
    await openMeasurements();
    expect(await screen.findByTestId('measurement-change')).toHaveTextContent(
      `Ha subido 1,5 cm desde el ${long('2026-12-02')}.`,
    );

    server = [entry('hip', '2026-12-02', 95), entry('hip', '2026-12-08', 95)];
    await pickType('hip');
    await waitFor(() => {
      expect(screen.getByTestId('measurement-change')).toHaveTextContent(
        `Sin cambios desde el ${long('2026-12-02')}.`,
      );
    });
  });

  it('con una sola medida no hay cambio, pero sí el historial', async () => {
    server = [entry('waist', '2026-12-08', 80.4)];

    await openMeasurements();

    await screen.findByTestId('measurement-latest');
    expect(screen.queryByTestId('measurement-change')).toBeNull();
    expect(screen.getByTestId('measurement-row-2026-12-08')).toBeOnTheScreen();
  });

  it('cambiar de tipo pide ese tipo y enseña SOLO sus medidas, con el botón marcado', async () => {
    server = [
      entry('waist', '2026-12-08', 80.4),
      entry('hip', '2026-12-07', 96),
      entry('hip', '2026-12-01', 97),
    ];
    await openMeasurements();
    await screen.findByTestId('measurement-latest');

    await pickType('hip');

    await waitFor(() => {
      expect(within(screen.getByTestId('measurement-latest')).getByText('96 cm')).toBeOnTheScreen();
    });
    expect(repo.measurementHistory).toHaveBeenCalledWith('cli-1', 'hip');
    expect(screen.getAllByTestId(/^measurement-row-/).map((row) => row.props.testID)).toEqual([
      'measurement-row-2026-12-07',
      'measurement-row-2026-12-01',
    ]);
    expect(screen.getByTestId('measurement-type-hip')).toHaveAccessibleName(
      'Cadera, medida seleccionada',
    );
    expect(screen.getByTestId('measurement-type-waist')).toHaveAccessibleName('Cintura');
    // Y el seleccionado va relleno y el resto no (el estado no va solo en el nombre accesible).
    expect(fillOf('measurement-type-hip')).not.toBe(fillOf('measurement-type-waist'));
    expect(fillOf('measurement-type-waist')).toBe(fillOf('measurement-type-chest'));
  });

  it('mientras lee el otro tipo no enseña lo del anterior', async () => {
    server = [entry('waist', '2026-12-08', 80.4)];
    await openMeasurements();
    await screen.findByTestId('measurement-latest');
    repo.measurementHistory.mockReturnValueOnce(new Promise(() => undefined));

    await pickType('chest');

    expect(await screen.findByText(texts.loading)).toBeOnTheScreen();
    expect(screen.queryByTestId('measurement-latest')).toBeNull();
    expect(screen.queryByTestId('measurement-row-2026-12-08')).toBeNull();
  });

  it('el porcentaje de grasa va en % y su cambio en puntos', async () => {
    server = [entry('body_fat_pct', '2026-12-02', 19), entry('body_fat_pct', '2026-12-08', 18.5)];
    await openMeasurements();

    await pickType('body_fat_pct');

    const latest = await screen.findByTestId('measurement-latest');
    expect(within(latest).getByText('18,5 %')).toBeOnTheScreen();
    expect(screen.getByTestId('measurement-change')).toHaveTextContent(
      `Ha bajado 0,5 puntos desde el ${long('2026-12-02')}.`,
    );
    expect(
      within(screen.getByTestId('measurement-row-2026-12-02')).getByText('19 %'),
    ).toBeOnTheScreen();
  });

  describe('si no se puede leer', () => {
    it('dice el fallo con el texto de su código y «Reintentar» lo vuelve a pedir, con el selector a la vista', async () => {
      repo.measurementHistory.mockRejectedValueOnce(new AppError('forbidden'));

      await openMeasurements();

      expect(await screen.findByText(errorsTexts.forbidden)).toBeOnTheScreen();
      expect(screen.getByRole('alert', { name: errorsTexts.forbidden })).toBeOnTheScreen();
      expect(screen.queryByTestId('measurement-empty')).toBeNull();
      expect(screen.getByTestId('measurement-type-hip')).toBeOnTheScreen();
      expect(screen.queryByTestId('toast')).toBeNull();
      server = [entry('waist', '2026-12-08', 80.4)];
      await fireEvent.press(screen.getByRole('button', { name: texts.retry }));

      expect(await screen.findByTestId('measurement-latest')).toBeOnTheScreen();
      expect(repo.measurementHistory).toHaveBeenCalledTimes(2);
    });

    it('sin red lo dice como «sin conexión», nunca como «cargando»', async () => {
      await openProgress();
      await fireEvent.press(await screen.findByTestId('progress-section-weight'));
      onlineManager.setOnline(false);
      repo.measurementHistory.mockRejectedValue(new AppError('network'));

      await fireEvent.press(screen.getByTestId('progress-section-measurements'));

      expect(await screen.findByText(errorsTexts.network)).toBeOnTheScreen();
      expect(screen.queryByText(texts.loading)).toBeNull();
      expect(screen.getByRole('button', { name: texts.retry })).toBeOnTheScreen();
    });

    it('se puede cambiar a otro tipo estando en un fallo, y ese sí se lee', async () => {
      repo.measurementHistory.mockRejectedValueOnce(new AppError('server'));
      server = [entry('hip', '2026-12-08', 96)];
      await openMeasurements();
      expect(await screen.findByText(errorsTexts.server)).toBeOnTheScreen();

      await pickType('hip');

      expect(await screen.findByTestId('measurement-latest')).toBeOnTheScreen();
      expect(screen.queryByText(errorsTexts.server)).toBeNull();
    });

    it('un refresco que falla con la lista ya leída la deja y avisa', async () => {
      server = [entry('waist', '2026-12-08', 80.4)];
      await openMeasurements();
      await screen.findByTestId('measurement-latest');
      repo.measurementHistory.mockRejectedValueOnce(new AppError('server'));

      await testRouter.navigate('/client/check-in');
      await waitFor(() => {
        expect(screen).toHavePathname('/client/check-in');
      });
      await testRouter.navigate('/client/progress');

      expect(await screen.findByText(errorsTexts.server)).toBeOnTheScreen();
      expect(screen.getByTestId('measurement-latest')).toBeOnTheScreen();
      const reads = repo.measurementHistory.mock.calls.length;
      await fireEvent.press(
        within(screen.getByTestId('toast')).getByRole('button', { name: 'Reintentar' }),
      );
      await waitFor(() => {
        expect(repo.measurementHistory.mock.calls.length).toBeGreaterThan(reads);
      });
      expect(screen.getByTestId('measurement-latest')).toBeOnTheScreen();
    });
  });

  it('vuelve a leer el historial que se ve al recuperar el foco', async () => {
    server = [entry('waist', '2026-12-08', 80.4)];
    await openMeasurements();
    await screen.findByTestId('measurement-latest');
    const reads = repo.measurementHistory.mock.calls.length;
    server = [entry('waist', '2026-12-09', 79.9), entry('waist', '2026-12-08', 80.4)];

    await testRouter.navigate('/client/check-in');
    await waitFor(() => {
      expect(screen).toHavePathname('/client/check-in');
    });
    await testRouter.navigate('/client/progress');

    await waitFor(() => {
      expect(repo.measurementHistory.mock.calls.length).toBeGreaterThan(reads);
    });
    expect(await screen.findByTestId('measurement-row-2026-12-09')).toBeOnTheScreen();
  });

  it('al recuperar el foco con escrituras sin enviar en la cola NO relee el historial (traería el servidor sin la medida)', async () => {
    server = [entry('waist', '2026-12-08', 80.4)];
    await openMeasurements();
    await screen.findByTestId('measurement-latest');
    const reads = repo.measurementHistory.mock.calls.length;
    pendingWrites.mockResolvedValue(true);

    await testRouter.navigate('/client/check-in');
    await waitFor(() => {
      expect(screen).toHavePathname('/client/check-in');
    });
    await testRouter.navigate('/client/progress');
    await waitFor(() => {
      expect(pendingWrites).toHaveBeenCalledWith('cli-1');
    });
    await jest.advanceTimersByTimeAsync(0);

    expect(repo.measurementHistory.mock.calls.length).toBe(reads);
  });

  it('«Registrar medida» abre el formulario con el tipo que se está viendo', async () => {
    await openMeasurements();
    await pickType('thigh');

    await fireEvent.press(screen.getByTestId('measurement-add'));

    await waitFor(() => {
      expect(screen).toHavePathname('/client/measurements/new');
    });
    expect(await screen.findByTestId('measurement-form-type-thigh')).toBeChecked();
    expect(screen.getByTestId('measurement-form-type-waist')).not.toBeChecked();
  });
});

describe('Registrar medida (T5.7)', () => {
  it('abre con el día de hoy escrito, el valor vacío y la cintura elegida', async () => {
    await openForm();

    expect(screen.getByTestId('measurement-date')).toHaveDisplayValue(TODAY_INPUT);
    expect(screen.getByTestId('measurement-value')).toHaveDisplayValue('');
    expect(screen.getByTestId('measurement-form-type-waist')).toBeChecked();
    expect(screen.getByText(texts.form.valueHint)).toBeOnTheScreen();
    expect(screen.getByText(texts.form.dateHint)).toBeOnTheScreen();
    expect(screen.getByTestId('measurement-value').props.inputMode).toBe('decimal');
    expect(screen.getByTestId('measurement-value').props.maxLength).toBe(8);
    expect(screen.getByTestId('measurement-date').props.maxLength).toBe(10);
    expect(screen.getByTestId('measurement-date').props.inputMode).toBe('numeric');
  });

  it('enseña los seis tipos como un grupo de opciones, sin el peso', async () => {
    await openForm();

    expect(screen.getByLabelText(texts.form.type).props.accessibilityRole).toBe('radiogroup');
    expect(screen.getAllByRole('radio')).toHaveLength(6);
    for (const [type, name] of [
      ['waist', 'Cintura'],
      ['hip', 'Cadera'],
      ['chest', 'Pecho'],
      ['arm', 'Brazo'],
      ['thigh', 'Muslo'],
      ['body_fat_pct', '% de grasa'],
    ] as const) {
      expect(screen.getByTestId(`measurement-form-type-${type}`)).toHaveAccessibleName(name);
    }
  });

  it('la etiqueta del valor lleva la unidad del tipo y cambia con él', async () => {
    await openForm();
    expect(screen.getByLabelText('Valor (cm)')).toBeOnTheScreen();

    await chooseFormType('body_fat_pct');

    expect(await screen.findByLabelText('Valor (%)')).toBeOnTheScreen();
    expect(screen.getByTestId('measurement-form-type-body_fat_pct')).toBeChecked();
    expect(screen.getByTestId('measurement-form-type-waist')).not.toBeChecked();
  });

  it('un tipo que no existe en la ruta (ni el peso) abre con la cintura', async () => {
    await openProgress();
    await testRouter.navigate('/client/measurements/new?type=weight');
    await waitFor(() => {
      expect(screen).toHavePathname('/client/measurements/new');
    });

    expect(await screen.findByTestId('measurement-form-type-waist')).toBeChecked();
  });

  it('un tipo repetido en la ruta (llega como lista) abre con el primero', async () => {
    await openProgress();
    await testRouter.navigate('/client/measurements/new?type=arm&type=hip');
    await waitFor(() => {
      expect(screen).toHavePathname('/client/measurements/new');
    });

    expect(await screen.findByTestId('measurement-form-type-arm')).toBeChecked();
    expect(screen.getByTestId('measurement-form-type-hip')).not.toBeChecked();
  });

  it('un tipo válido en la ruta se abre elegido', async () => {
    await openProgress();
    await testRouter.navigate('/client/measurements/new?type=arm');
    await waitFor(() => {
      expect(screen).toHavePathname('/client/measurements/new');
    });

    expect(await screen.findByTestId('measurement-form-type-arm')).toBeChecked();
  });

  it('guarda la medida con coma decimal, del tipo y el día escritos, y vuelve con la lista releída', async () => {
    await openForm('hip');

    await fill('96,5');
    await fireEvent.press(screen.getByTestId('measurement-save'));

    await waitFor(() => {
      expect(screen).toHavePathname('/client/progress');
    });
    expect(repo.saveMeasurement).toHaveBeenCalledTimes(1);
    expect(repo.saveMeasurement).toHaveBeenCalledWith({
      id: expect.stringMatching(/^[0-9a-f-]{36}$/) as string,
      clientId: 'cli-1',
      type: 'hip',
      localDate: TODAY,
      value: 96.5,
      clientUpdatedAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/) as string,
    });
    // Al volver sigue la sección y el tipo que se veían, con la medida nueva ya leída.
    const latest = await screen.findByTestId('measurement-latest');
    expect(within(latest).getByText('96,5 cm')).toBeOnTheScreen();
    expect(screen.getByTestId(`measurement-row-${TODAY}`)).toBeOnTheScreen();
    expect(screen.getByTestId('measurement-type-hip')).toHaveAccessibleName(
      'Cadera, medida seleccionada',
    );
  });

  it('acepta el punto y un día anterior', async () => {
    await openForm();

    await fill('81.25', '05/12/2026');
    await fireEvent.press(screen.getByTestId('measurement-save'));

    await waitFor(() => {
      expect(repo.saveMeasurement).toHaveBeenCalledTimes(1);
    });
    expect(repo.saveMeasurement).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'waist', localDate: '2026-12-05', value: 81.25 }),
    );
  });

  it('cambiar el tipo en el formulario guarda el otro tipo', async () => {
    await openForm();
    await chooseFormType('body_fat_pct');

    await fill('18,5');
    await fireEvent.press(screen.getByTestId('measurement-save'));

    await waitFor(() => {
      expect(repo.saveMeasurement).toHaveBeenCalledTimes(1);
    });
    expect(repo.saveMeasurement).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'body_fat_pct', value: 18.5 }),
    );
  });

  it('«Hoy» devuelve el día de hoy', async () => {
    await openForm();
    await fill('81', '01/12/2026');

    await fireEvent.press(screen.getByTestId('measurement-today'));

    await waitFor(() => {
      expect(screen.getByTestId('measurement-date')).toHaveDisplayValue(TODAY_INPUT);
    });
  });

  it('sin valor avisa y no guarda', async () => {
    await openForm();

    await fireEvent.press(screen.getByTestId('measurement-save'));

    expect(await screen.findByText(texts.validation.valueRequired)).toBeOnTheScreen();
    expect(repo.saveMeasurement).not.toHaveBeenCalled();
    expect(screen).toHavePathname('/client/measurements/new');
  });

  it('un valor que no es un número avisa y no guarda', async () => {
    await openForm();
    await fill('abc');

    await fireEvent.press(screen.getByTestId('measurement-save'));

    expect(await screen.findByText(texts.validation.valueInvalid)).toBeOnTheScreen();
    expect(repo.saveMeasurement).not.toHaveBeenCalled();
  });

  it.each([
    ['waist', '19,9', '«Cintura» debe estar entre 20 cm y 300 cm.'],
    ['hip', '300,5', '«Cadera» debe estar entre 20 cm y 300 cm.'],
    ['chest', '10', '«Pecho» debe estar entre 20 cm y 300 cm.'],
    ['arm', '150', '«Brazo» debe estar entre 5 cm y 100 cm.'],
    ['thigh', '151', '«Muslo» debe estar entre 10 cm y 150 cm.'],
    ['body_fat_pct', '80', '«% de grasa» debe estar entre 1 % y 75 %.'],
  ] as const)(
    'un valor fuera del rango de «%s» (%s) avisa con SUS límites y no guarda',
    async (type, value, message) => {
      await openForm(type);
      await fill(value);

      await fireEvent.press(screen.getByTestId('measurement-save'));

      expect(await screen.findByText(message)).toBeOnTheScreen();
      expect(repo.saveMeasurement).not.toHaveBeenCalled();
    },
  );

  it('el mismo número vale para un tipo y no para otro: cambiar de tipo limpia el aviso y deja guardar', async () => {
    await openForm('arm');
    await fill('150');
    await fireEvent.press(screen.getByTestId('measurement-save'));
    expect(await screen.findByText('«Brazo» debe estar entre 5 cm y 100 cm.')).toBeOnTheScreen();

    await chooseFormType('chest');

    await waitFor(() => {
      expect(screen.queryByText(/debe estar entre/)).toBeNull();
    });
    await fireEvent.press(screen.getByTestId('measurement-save'));
    await waitFor(() => {
      expect(repo.saveMeasurement).toHaveBeenCalledTimes(1);
    });
    expect(repo.saveMeasurement).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'chest', value: 150 }),
    );
  });

  it.each([
    ['31/02/2026', texts.validation.dateInvalid],
    ['10/12/2026', texts.validation.dateFuture],
    ['31/12/1999', texts.validation.dateRange],
  ])('un día «%s» avisa y no guarda', async (date, message) => {
    await openForm();
    await fill('81', date);

    await fireEvent.press(screen.getByTestId('measurement-save'));

    expect(await screen.findByText(message)).toBeOnTheScreen();
    expect(repo.saveMeasurement).not.toHaveBeenCalled();
  });

  it('si ese tipo ya tiene medida ese día avisa de que se sustituirá, y desaparece al cambiar de día o de tipo', async () => {
    server = [entry('waist', TODAY, 81.5)];
    await openForm();

    expect(
      await screen.findByText(
        'Ese día ya tienes guardado 81,5 cm (Cintura): se sustituirá por el nuevo.',
      ),
    ).toBeOnTheScreen();
    await fireEvent.changeText(screen.getByTestId('measurement-date'), '08/12/2026');
    await waitFor(() => {
      expect(screen.queryByText(/se sustituirá/)).toBeNull();
    });
    expect(screen.getByText(texts.form.dateHint)).toBeOnTheScreen();

    await fireEvent.changeText(screen.getByTestId('measurement-date'), TODAY_INPUT);
    expect(await screen.findByText(/se sustituirá/)).toBeOnTheScreen();
    await chooseFormType('hip');
    await waitFor(() => {
      expect(screen.queryByText(/se sustituirá/)).toBeNull();
    });
  });

  it('el aviso de sustitución es del tipo elegido: la cadera de hoy avisa en «Cadera» y no en «Cintura»', async () => {
    server = [entry('hip', TODAY, 95.5)];
    await openForm('hip');

    expect(
      await screen.findByText(
        'Ese día ya tienes guardado 95,5 cm (Cadera): se sustituirá por el nuevo.',
      ),
    ).toBeOnTheScreen();
    await chooseFormType('waist');
    await waitFor(() => {
      expect(screen.queryByText(/se sustituirá/)).toBeNull();
    });
    await chooseFormType('hip');
    expect(await screen.findByText(/\(Cadera\)/)).toBeOnTheScreen();
  });

  it('corregir una medida de un día la guarda y la lista tiene UNA medida por día y tipo', async () => {
    server = [entry('waist', TODAY, 81.5)];
    await openForm();

    await fill('81');
    await fireEvent.press(screen.getByTestId('measurement-save'));

    await waitFor(() => {
      expect(screen).toHavePathname('/client/progress');
    });
    expect(repo.saveMeasurement).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'waist', localDate: TODAY, value: 81 }),
    );
    await waitFor(() => {
      expect(within(screen.getByTestId('measurement-latest')).getByText('81 cm')).toBeOnTheScreen();
    });
    expect(screen.getAllByTestId(/^measurement-row-/)).toHaveLength(1);
  });

  it('mientras guarda, el botón muestra el progreso y no se guarda dos veces', async () => {
    repo.saveMeasurement.mockReturnValue(new Promise(() => undefined));
    await openForm();
    await fill('81');

    await fireEvent.press(screen.getByTestId('measurement-save'));

    await waitFor(() => {
      expect(screen.getByTestId('measurement-save')).toBeBusy();
    });
    await fireEvent.press(screen.getByTestId('measurement-save'));
    expect(repo.saveMeasurement).toHaveBeenCalledTimes(1);
  });

  it('si falla avisa con «Reintentar», conserva lo escrito y reintenta con lo mismo', async () => {
    repo.saveMeasurement.mockRejectedValueOnce(new AppError('network'));
    await openForm('arm');
    await fill('31,5', '05/12/2026');

    await fireEvent.press(screen.getByTestId('measurement-save'));

    expect(await screen.findByText(errorsTexts.network)).toBeOnTheScreen();
    expect(screen.getByTestId('measurement-value')).toHaveDisplayValue('31,5');
    expect(screen.getByTestId('measurement-date')).toHaveDisplayValue('05/12/2026');
    expect(screen.getByTestId('measurement-form-type-arm')).toBeChecked();
    expect(screen).toHavePathname('/client/measurements/new');
    await fireEvent.press(
      within(screen.getByTestId('toast')).getByRole('button', { name: 'Reintentar' }),
    );

    await waitFor(() => {
      expect(repo.saveMeasurement).toHaveBeenCalledTimes(2);
    });
    expect(repo.saveMeasurement).toHaveBeenLastCalledWith(
      expect.objectContaining({ type: 'arm', localDate: '2026-12-05', value: 31.5 }),
    );
    await waitFor(() => {
      expect(screen).toHavePathname('/client/progress');
    });
  });

  it('un conflicto (otro dispositivo guardó esa medida) lo dice y no ofrece reintentar lo mismo', async () => {
    repo.saveMeasurement.mockRejectedValueOnce(new AppError('conflict'));
    await openForm();
    await fill('81');

    await fireEvent.press(screen.getByTestId('measurement-save'));

    expect(await screen.findByText(errorsTexts.conflict)).toBeOnTheScreen();
    expect(
      within(screen.getByTestId('toast')).queryByRole('button', { name: 'Reintentar' }),
    ).toBeNull();
    expect(screen.getByTestId('measurement-value')).toHaveDisplayValue('81');
  });

  it('si se sale mientras guarda y falla, el aviso sale igualmente', async () => {
    let fail: (error: unknown) => void = () => undefined;
    repo.saveMeasurement.mockReturnValue(
      new Promise<void>((_resolve, reject) => {
        fail = reject;
      }),
    );
    await openForm();
    await fill('81');
    await fireEvent.press(screen.getByTestId('measurement-save'));
    await waitFor(() => {
      expect(screen.getByTestId('measurement-save')).toBeBusy();
    });
    await testRouter.back();
    await waitFor(() => {
      expect(screen).toHavePathname('/client/progress');
    });

    fail(new AppError('network'));

    expect(await screen.findByText(errorsTexts.network)).toBeOnTheScreen();
    expect(screen).toHavePathname('/client/progress');
  });

  it('si se sale mientras guarda y acaba bien, no se arrastra a otra pantalla', async () => {
    let finish: () => void = () => undefined;
    repo.saveMeasurement.mockReturnValue(
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
    );
    await openForm();
    await fill('81');
    await fireEvent.press(screen.getByTestId('measurement-save'));
    await waitFor(() => {
      expect(screen.getByTestId('measurement-save')).toBeBusy();
    });
    await testRouter.back();
    await waitFor(() => {
      expect(screen).toHavePathname('/client/progress');
    });
    const reads = repo.measurementHistory.mock.calls.length;

    await act(async () => {
      finish();
    });
    await jest.advanceTimersByTimeAsync(0);

    expect(screen).toHavePathname('/client/progress');
    // Guardar en la cola no relee: el servidor aún no tiene la medida y la pisaría (se relee al vaciarse la cola).
    expect(repo.measurementHistory.mock.calls.length).toBe(reads);
  });

  it('abierto sin pantalla anterior, al guardar lleva a «Progreso»', async () => {
    await openClient();
    await testRouter.replace('/client/measurements/new');
    await waitFor(() => {
      expect(screen).toHavePathname('/client/measurements/new');
    });
    await fill('81');

    await fireEvent.press(await screen.findByTestId('measurement-save'));

    await waitFor(() => {
      expect(screen).toHavePathname('/client/progress');
    });
    expect(repo.saveMeasurement).toHaveBeenCalledTimes(1);
  });
});
