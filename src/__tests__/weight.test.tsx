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
import { sortWeightEntries, type WeightEntry } from '@/features/tracking/domain/weight';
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
// Lo único de la cola que usan estas pantallas es saber si queda algo por enviar (para no releer encima de un guardado).
jest.mock('@/core/offline', () => ({
  ...jest.requireActual<typeof OfflineModule>('@/core/offline'),
  hasPendingSyncWrites: jest.fn(),
}));
const pendingWrites = jest.mocked(hasPendingSyncWrites);

jest.mock('@/features/tracking/data/body-measurements-repository', () => ({
  WEIGHT_HISTORY_LIMIT: 400,
  bodyMeasurementsRepository: { weightHistory: jest.fn(), saveWeight: jest.fn() },
}));

const onboarding = jest.mocked(onboardingRepository);
const links = jest.mocked(linksRepository);
const today = jest.mocked(todayRepository);
const repo = jest.mocked(bodyMeasurementsRepository);
const texts = trackingTexts.weight;

/** El reloj fijo: el miércoles 9 de diciembre de 2026 a mediodía. Las pruebas no dependen del día en que se ejecutan. */
const NOW = new Date(2026, 11, 9, 12, 0, 0);
const TODAY = '2026-12-09';
const TODAY_INPUT = '09/12/2026';

const entry = (localDate: string, valueKg: number): WeightEntry => ({
  id: `w-${localDate}`,
  localDate,
  valueKg,
});

const long = (localDate: string) => formatLongDate(localDateToDate(localDate) ?? NOW);

/** El «servidor»: guarda lo que se le escribe y lo devuelve al releer, para comprobar el estado final y no solo las llamadas. */
let server: readonly WeightEntry[];

/** Abre la zona del cliente («Hoy») como la vería quien tiene el alta completa. */
async function openClient() {
  useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
  onboarding.readState.mockResolvedValue({ completed: true, role: 'client' });
  await renderApp('/client');
  await waitFor(() => {
    expect(screen).toHavePathname('/client');
  });
}

/** Abre «Progreso» (la pestaña) desde «Hoy». */
async function openProgress() {
  await openClient();
  await testRouter.navigate('/client/progress');
  await waitFor(() => {
    expect(screen).toHavePathname('/client/progress');
  });
}

async function openForm() {
  await openProgress();
  await fireEvent.press(await screen.findByTestId('weight-add'));
  await waitFor(() => {
    expect(screen).toHavePathname('/client/weight/new');
  });
  await screen.findByTestId('weight-value');
}

async function fill(value: string, date?: string) {
  await fireEvent.changeText(screen.getByTestId('weight-value'), value);
  if (date !== undefined) {
    await fireEvent.changeText(screen.getByTestId('weight-date'), date);
  }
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
  repo.weightHistory.mockReset().mockImplementation(() => Promise.resolve(server));
  repo.saveWeight.mockReset().mockImplementation((input) => {
    server = sortWeightEntries([
      ...server.filter((item) => item.localDate !== input.localDate),
      { id: input.id, localDate: input.localDate, valueKg: input.valueKg },
    ]);
    return Promise.resolve();
  });
  useSessionStore.setState(LOADING_SESSION);
  useRecoveryStore.setState({ pending: false });
  useToastStore.setState({ toast: null });
});

describe('«Progreso» · el peso (T5.6)', () => {
  it('pide el historial de peso del propio cliente', async () => {
    await openProgress();

    await screen.findByTestId('weight-empty');
    expect(repo.weightHistory).toHaveBeenCalledWith('cli-1');
  });

  it('sin pesos invita a registrar el primero y no pinta gráfica ni historial', async () => {
    await openProgress();

    expect(await screen.findByText(texts.empty.title)).toBeOnTheScreen();
    expect(screen.getByText(texts.empty.description)).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: texts.add })).toBeOnTheScreen();
    expect(screen.queryByTestId('weight-chart')).toBeNull();
    expect(screen.queryByText(texts.history.title)).toBeNull();
  });

  it('mientras lee dice que carga, sin enseñar «sin pesos»', async () => {
    let resolve: (entries: readonly WeightEntry[]) => void = () => undefined;
    repo.weightHistory.mockReturnValue(
      new Promise<readonly WeightEntry[]>((done) => {
        resolve = done;
      }),
    );

    await openProgress();

    expect(await screen.findByText(texts.loading)).toBeOnTheScreen();
    expect(screen.queryByTestId('weight-empty')).toBeNull();
    resolve([]);
    expect(await screen.findByTestId('weight-empty')).toBeOnTheScreen();
    expect(screen.queryByText(texts.loading)).toBeNull();
  });

  it('con pesos enseña el último, lo que cambió desde el anterior y el historial del más reciente al más antiguo', async () => {
    server = [entry('2026-11-20', 74), entry('2026-12-08', 72.4), entry('2026-12-02', 73)];

    await openProgress();

    const latest = await screen.findByTestId('weight-latest');
    expect(within(latest).getByText('72,4 kg')).toBeOnTheScreen();
    expect(within(latest).getByText(long('2026-12-08'))).toBeOnTheScreen();
    expect(screen.getByTestId('weight-change')).toHaveTextContent(
      `Has bajado 0,6 kg desde el ${long('2026-12-02')}.`,
    );
    expect(screen.getByText(texts.history.title)).toBeOnTheScreen();
    const rows = ['2026-12-08', '2026-12-02', '2026-11-20'].map((day) =>
      screen.getByTestId(`weight-row-${day}`),
    );
    expect(within(rows[0]!).getByText('72,4 kg')).toBeOnTheScreen();
    expect(within(rows[1]!).getByText('73 kg')).toBeOnTheScreen();
    expect(within(rows[2]!).getByText('74 kg')).toBeOnTheScreen();
    expect(within(rows[2]!).getByText(long('2026-11-20'))).toBeOnTheScreen();
    // El servidor las dio desordenadas: la lista las enseña del día más reciente al más antiguo.
    expect(screen.getAllByTestId(/^weight-row-/).map((row) => row.props.testID)).toEqual([
      'weight-row-2026-12-08',
      'weight-row-2026-12-02',
      'weight-row-2026-11-20',
    ]);
  });

  it('un aumento dice «subido» y que no cambia dice «sin cambios»', async () => {
    server = [entry('2026-12-02', 70), entry('2026-12-08', 70.5)];
    await openProgress();
    expect(await screen.findByTestId('weight-change')).toHaveTextContent(
      `Has subido 0,5 kg desde el ${long('2026-12-02')}.`,
    );
  });

  it('el mismo peso que la vez anterior dice que no ha cambiado', async () => {
    server = [entry('2026-12-02', 70), entry('2026-12-08', 70)];
    await openProgress();
    expect(await screen.findByTestId('weight-change')).toHaveTextContent(
      `Sin cambios desde el ${long('2026-12-02')}.`,
    );
  });

  it('con un solo peso no hay cambio ni gráfica, pero sí el historial', async () => {
    server = [entry('2026-12-08', 72.4)];

    await openProgress();

    await screen.findByTestId('weight-latest');
    expect(screen.queryByTestId('weight-change')).toBeNull();
    expect(screen.queryByTestId('weight-chart')).toBeNull();
    expect(screen.getByTestId('weight-row-2026-12-08')).toBeOnTheScreen();
  });

  describe('la gráfica', () => {
    it('es una imagen con una frase que dice de dónde a dónde va y entre qué valores', async () => {
      server = [entry('2026-12-01', 73), entry('2026-12-08', 72)];

      await openProgress();

      const chart = await screen.findByTestId('weight-chart');
      expect(chart).toHaveAccessibleName(
        `Gráfica de tu peso del ${long('2026-12-01')} al ${long('2026-12-08')}: de 73 kg a 72 kg, con un mínimo de 72 kg y un máximo de 73 kg.`,
      );
      expect(chart.props.accessibilityRole).toBe('image');
      expect(chart.props.accessible).toBe(true);
      // El dibujo no se lee por separado: la imagen ya lo cuenta con su frase.
      expect(
        screen.getByTestId('weight-chart-canvas', { includeHiddenElements: true }).props
          .importantForAccessibility,
      ).toBe('no-hide-descendants');
      expect(within(chart).getByText('Entre 72 y 73 kg')).toBeOnTheScreen();
      expect(within(chart).getByText(long('2026-12-01'))).toBeOnTheScreen();
      expect(within(chart).getByText(long('2026-12-08'))).toBeOnTheScreen();
    });

    it('no dibuja hasta medir el ancho; luego la línea va del más antiguo (arriba, el más pesado) al más reciente', async () => {
      server = [entry('2026-12-01', 73), entry('2026-12-08', 72)];
      await openProgress();
      await screen.findByTestId('weight-chart');
      expect(screen.queryByTestId('weight-chart-line', { includeHiddenElements: true })).toBeNull();

      await fireEvent(
        screen.getByTestId('weight-chart-canvas', { includeHiddenElements: true }),
        'layout',
        {
          nativeEvent: { layout: { x: 0, y: 0, width: 300, height: 160 } },
        },
      );

      const line = await screen.findByTestId('weight-chart-line', { includeHiddenElements: true });
      // 300 × 160 con 12 de margen: el más antiguo (73 kg) arriba a la izquierda y el último (72 kg) abajo a la derecha.
      // La librería lo traduce a un trazo `d` («M12 12 288 148»): se comparan los números, no su formato.
      expect(String(line.props.d).match(/-?\d+(?:\.\d+)?/g)).toEqual(['12', '12', '288', '148']);
    });

    it('con pocos registros pinta un punto por registro y el último más grande; con muchos, solo el último', async () => {
      server = [entry('2026-12-01', 73), entry('2026-12-08', 72)];
      await openProgress();
      await screen.findByTestId('weight-chart');
      await fireEvent(
        screen.getByTestId('weight-chart-canvas', { includeHiddenElements: true }),
        'layout',
        {
          nativeEvent: { layout: { x: 0, y: 0, width: 300, height: 160 } },
        },
      );
      await screen.findByTestId('weight-chart-line', { includeHiddenElements: true });
      expect(
        screen.getAllByTestId('weight-chart-dot', { includeHiddenElements: true }),
      ).toHaveLength(2);
      expect(
        screen.getAllByTestId('weight-chart-last', { includeHiddenElements: true }),
      ).toHaveLength(1);
    });

    /** `count` pesos en días seguidos, con valores que varían. */
    const daily = (count: number) =>
      Array.from({ length: count }, (_, index) => {
        const day = new Date(Date.UTC(2026, 10, 1 + index));
        return entry(day.toISOString().slice(0, 10), 70 + (index % 3));
      });

    async function drawChart() {
      await openProgress();
      await screen.findByTestId('weight-chart');
      await fireEvent(
        screen.getByTestId('weight-chart-canvas', { includeHiddenElements: true }),
        'layout',
        { nativeEvent: { layout: { x: 0, y: 0, width: 300, height: 160 } } },
      );
      await screen.findByTestId('weight-chart-line', { includeHiddenElements: true });
    }

    it('con 31 registros todavía pinta un punto por cada uno', async () => {
      server = daily(31);

      await drawChart();

      expect(
        screen.getAllByTestId('weight-chart-dot', { includeHiddenElements: true }),
      ).toHaveLength(31);
      expect(
        screen.getAllByTestId('weight-chart-last', { includeHiddenElements: true }),
      ).toHaveLength(1);
    });

    it('con pesos sueltos (más de una semana entre ellos) y muchos registros solo marca el último punto', async () => {
      server = Array.from({ length: 32 }, (_unused, index) => {
        const day = new Date(Date.UTC(2026, 10, 1 - index * 7));
        return entry(day.toISOString().slice(0, 10), 70 + (index % 3));
      });

      await drawChart();

      expect(
        screen.queryAllByTestId('weight-chart-dot', { includeHiddenElements: true }),
      ).toHaveLength(0);
      expect(
        screen.getAllByTestId('weight-chart-last', { includeHiddenElements: true }),
      ).toHaveLength(1);
      expect(screen.queryByText(texts.chart.legend)).toBeNull();
      expect(screen.queryByTestId('weight-average')).toBeNull();
    });

    it('con pesos casi a diario la línea es la media de 7 días y cada registro, un punto neutro', async () => {
      server = daily(40);

      await drawChart();

      const dots = screen.getAllByTestId('weight-chart-dot', { includeHiddenElements: true });
      expect(dots).toHaveLength(40);
      // Los siete últimos: 71, 72, 70, 71, 72, 70, 71… la media, 70,86.
      expect(screen.getByTestId('weight-average')).toHaveTextContent('Media de 7 días: 70,86 kg');
      expect(screen.getByTestId('weight-chart').props.accessibilityLabel).toMatch(
        /kg\. La media de 7 días pasa de 70 kg a 70,86 kg\.$/,
      );
      expect(screen.getByText(texts.chart.legend)).toBeOnTheScreen();
    });
  });

  describe('si no se puede leer', () => {
    it('dice el fallo con el texto de su código y «Reintentar» lo vuelve a pedir', async () => {
      // Falla también la lectura de «Hoy», que enseña el último peso (ADR 0105): si no, «Progreso» ya lo tendría.
      repo.weightHistory.mockRejectedValue(new AppError('forbidden'));

      await openProgress();

      expect(await screen.findByText(errorsTexts.forbidden)).toBeOnTheScreen();
      expect(screen.getByRole('alert', { name: errorsTexts.forbidden })).toBeOnTheScreen();
      expect(screen.queryByTestId('weight-empty')).toBeNull();
      // Sin historial leído el fallo se ve en la propia pantalla: no hace falta, ni se repite, un aviso.
      expect(screen.queryByTestId('toast')).toBeNull();
      const reads = repo.weightHistory.mock.calls.length;
      repo.weightHistory.mockResolvedValue([entry('2026-12-08', 72.4)]);
      await fireEvent.press(screen.getByRole('button', { name: texts.retry }));

      expect(await screen.findByTestId('weight-latest')).toBeOnTheScreen();
      expect(repo.weightHistory).toHaveBeenCalledTimes(reads + 1);
    });

    it('sin red lo dice como «sin conexión», nunca como «cargando»', async () => {
      repo.weightHistory.mockRejectedValue(new AppError('network'));
      await openClient();
      onlineManager.setOnline(false);

      await testRouter.navigate('/client/progress');

      expect(await screen.findByText(errorsTexts.network)).toBeOnTheScreen();
      expect(screen.queryByText(texts.loading)).toBeNull();
      expect(screen.getByRole('button', { name: texts.retry })).toBeOnTheScreen();
    });

    it('un refresco que falla con la lista ya leída la deja y avisa', async () => {
      server = [entry('2026-12-08', 72.4)];
      await openProgress();
      await screen.findByTestId('weight-latest');
      repo.weightHistory.mockRejectedValueOnce(new AppError('server'));

      await testRouter.navigate('/client/check-in');
      await waitFor(() => {
        expect(screen).toHavePathname('/client/check-in');
      });
      await testRouter.navigate('/client/progress');

      expect(await screen.findByText(errorsTexts.server)).toBeOnTheScreen();
      expect(screen.getByTestId('weight-latest')).toBeOnTheScreen();
      // El aviso deja reintentar: «Reintentar» vuelve a leer y el historial sigue ahí.
      const reads = repo.weightHistory.mock.calls.length;
      await fireEvent.press(
        within(screen.getByTestId('toast')).getByRole('button', { name: 'Reintentar' }),
      );
      await waitFor(() => {
        expect(repo.weightHistory.mock.calls.length).toBeGreaterThan(reads);
      });
      expect(screen.getByTestId('weight-latest')).toBeOnTheScreen();
    });
  });

  it('vuelve a leer el historial al recuperar el foco', async () => {
    server = [entry('2026-12-08', 72.4)];
    await openProgress();
    await screen.findByTestId('weight-latest');
    const reads = repo.weightHistory.mock.calls.length;
    server = [entry('2026-12-09', 71.9), entry('2026-12-08', 72.4)];

    await testRouter.navigate('/client/check-in');
    await waitFor(() => {
      expect(screen).toHavePathname('/client/check-in');
    });
    await testRouter.navigate('/client/progress');

    await waitFor(() => {
      expect(repo.weightHistory.mock.calls.length).toBeGreaterThan(reads);
    });
    expect(await screen.findByTestId('weight-row-2026-12-09')).toBeOnTheScreen();
  });

  it('al recuperar el foco con escrituras sin enviar en la cola NO relee el historial (traería el servidor sin el peso)', async () => {
    server = [entry('2026-12-08', 72.4)];
    await openProgress();
    await screen.findByTestId('weight-latest');
    const reads = repo.weightHistory.mock.calls.length;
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

    expect(repo.weightHistory.mock.calls.length).toBe(reads);
  });

  it('«Registrar peso» abre el formulario', async () => {
    await openProgress();

    await fireEvent.press(await screen.findByTestId('weight-add'));

    await waitFor(() => {
      expect(screen).toHavePathname('/client/weight/new');
    });
  });
});

describe('Registrar peso (T5.6)', () => {
  it('abre con el día de hoy escrito y el peso vacío', async () => {
    await openForm();

    expect(screen.getByTestId('weight-date')).toHaveDisplayValue(TODAY_INPUT);
    expect(screen.getByTestId('weight-value')).toHaveDisplayValue('');
    expect(screen.getByText(texts.form.valueHint)).toBeOnTheScreen();
    expect(screen.getByText(texts.form.dateHint)).toBeOnTheScreen();
    expect(screen.getByTestId('weight-value').props.inputMode).toBe('decimal');
  });

  it('«−» y «+» parten del último peso anterior al día, sin rellenar el campo solos', async () => {
    server = [entry('2026-12-01', 73), entry('2026-12-08', 72)];
    await openForm();

    const minus = screen.getByRole('button', { name: 'Restar 0,1 kg' });
    expect(screen.getByTestId('weight-value')).toHaveDisplayValue('');
    expect(screen.getByText(`Anterior: 72 kg, el ${long('2026-12-08')}`)).toBeOnTheScreen();
    await fireEvent.press(minus);
    expect(screen.getByTestId('weight-value')).toHaveDisplayValue('71,9');
    await fireEvent.press(screen.getByRole('button', { name: 'Sumar 0,1 kg' }));
    expect(screen.getByTestId('weight-value')).toHaveDisplayValue('72,0');

    await fireEvent.press(screen.getByTestId('weight-save'));
    await waitFor(() => {
      expect(repo.saveWeight).toHaveBeenCalledWith(expect.objectContaining({ valueKg: 72 }));
    });
  });

  it('si ese día ya tiene peso, parten del suyo; y de un día anterior a todos, no hay de dónde', async () => {
    server = [entry('2026-12-01', 73), entry(TODAY, 70)];
    await openForm();

    await fireEvent.press(screen.getByTestId('weight-value-plus'));
    expect(screen.getByTestId('weight-value')).toHaveDisplayValue('70,1');

    await fill('', '30/11/2026');
    expect(screen.getByTestId('weight-value-minus')).toBeDisabled();
    expect(screen.getByTestId('weight-value-plus')).toBeDisabled();
    expect(screen.getByText(texts.form.valueHint)).toBeOnTheScreen();
    await fill('500');
    expect(screen.getByTestId('weight-value-plus')).toBeDisabled();
    expect(screen.getByTestId('weight-value-minus')).toBeEnabled();
  });

  it('guarda el peso con coma decimal, del día escrito, y vuelve con la lista releída', async () => {
    await openForm();

    await fill('72,5');
    await fireEvent.press(screen.getByTestId('weight-save'));

    await waitFor(() => {
      expect(screen).toHavePathname('/client/progress');
    });
    expect(repo.saveWeight).toHaveBeenCalledTimes(1);
    expect(repo.saveWeight).toHaveBeenCalledWith({
      id: expect.stringMatching(/^[0-9a-f-]{36}$/) as string,
      clientId: 'cli-1',
      localDate: TODAY,
      valueKg: 72.5,
      clientUpdatedAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/) as string,
    });
    const latest = await screen.findByTestId('weight-latest');
    expect(within(latest).getByText('72,5 kg')).toBeOnTheScreen();
    expect(screen.getByTestId(`weight-row-${TODAY}`)).toBeOnTheScreen();
  });

  it('acepta el punto y un día anterior', async () => {
    await openForm();

    await fill('71.25', '05/12/2026');
    await fireEvent.press(screen.getByTestId('weight-save'));

    await waitFor(() => {
      expect(repo.saveWeight).toHaveBeenCalledTimes(1);
    });
    expect(repo.saveWeight).toHaveBeenCalledWith(
      expect.objectContaining({ localDate: '2026-12-05', valueKg: 71.25 }),
    );
  });

  it('«Hoy» devuelve el día de hoy', async () => {
    await openForm();
    await fill('72', '01/12/2026');

    await fireEvent.press(screen.getByTestId('weight-today'));

    await waitFor(() => {
      expect(screen.getByTestId('weight-date')).toHaveDisplayValue(TODAY_INPUT);
    });
  });

  it('sin peso avisa y no guarda', async () => {
    await openForm();

    await fireEvent.press(screen.getByTestId('weight-save'));

    expect(await screen.findByText(texts.validation.valueRequired)).toBeOnTheScreen();
    expect(repo.saveWeight).not.toHaveBeenCalled();
    expect(screen).toHavePathname('/client/weight/new');
  });

  it.each([
    ['abc', texts.validation.valueInvalid],
    ['19,9', texts.validation.valueRange],
    ['500,5', texts.validation.valueRange],
  ])('un peso «%s» avisa y no guarda', async (value, message) => {
    await openForm();
    await fill(value);

    await fireEvent.press(screen.getByTestId('weight-save'));

    expect(await screen.findByText(message)).toBeOnTheScreen();
    expect(repo.saveWeight).not.toHaveBeenCalled();
  });

  it.each([
    ['31/02/2026', texts.validation.dateInvalid],
    ['10/12/2026', texts.validation.dateFuture],
    ['31/12/1999', texts.validation.dateRange],
  ])('un día «%s» avisa y no guarda', async (date, message) => {
    await openForm();
    await fill('72', date);

    await fireEvent.press(screen.getByTestId('weight-save'));

    expect(await screen.findByText(message)).toBeOnTheScreen();
    expect(repo.saveWeight).not.toHaveBeenCalled();
  });

  it('el campo del peso y el del día tienen tope de longitud', async () => {
    await openForm();

    expect(screen.getByTestId('weight-value').props.maxLength).toBe(8);
    expect(screen.getByTestId('weight-date').props.maxLength).toBe(10);
    expect(screen.getByTestId('weight-date').props.inputMode).toBe('numeric');
  });

  it('si ese día ya tiene peso avisa de que se sustituirá, y desaparece al cambiar de día', async () => {
    server = [entry(TODAY, 72.4)];
    await openForm();

    expect(
      await screen.findByText('Ese día ya tienes 72,4 kg: se sustituirá por el nuevo.'),
    ).toBeOnTheScreen();
    await fireEvent.changeText(screen.getByTestId('weight-date'), '08/12/2026');
    await waitFor(() => {
      expect(screen.queryByText(/se sustituirá/)).toBeNull();
    });
    expect(screen.getByText(texts.form.dateHint)).toBeOnTheScreen();
  });

  it('corregir el peso de un día lo guarda como un valor nuevo de ese día y la lista tiene UN peso por día', async () => {
    server = [entry(TODAY, 72.4)];
    await openForm();

    await fill('72');
    await fireEvent.press(screen.getByTestId('weight-save'));

    await waitFor(() => {
      expect(screen).toHavePathname('/client/progress');
    });
    expect(repo.saveWeight).toHaveBeenCalledWith(
      expect.objectContaining({ localDate: TODAY, valueKg: 72 }),
    );
    // El aviso de datos nuevos a la pantalla va en un temporizador: se espera a verlo en lugar de leer de golpe.
    await waitFor(() => {
      expect(within(screen.getByTestId('weight-latest')).getByText('72 kg')).toBeOnTheScreen();
    });
    expect(screen.getAllByTestId(/^weight-row-/)).toHaveLength(1);
  });

  it('mientras guarda, el botón muestra el progreso y no se guarda dos veces', async () => {
    repo.saveWeight.mockReturnValue(new Promise(() => undefined));
    await openForm();
    await fill('72');

    await fireEvent.press(screen.getByTestId('weight-save'));

    await waitFor(() => {
      expect(screen.getByTestId('weight-save')).toBeBusy();
    });
    await fireEvent.press(screen.getByTestId('weight-save'));
    expect(repo.saveWeight).toHaveBeenCalledTimes(1);
  });

  it('si falla avisa con «Reintentar», conserva lo escrito y reintenta con lo mismo', async () => {
    repo.saveWeight.mockRejectedValueOnce(new AppError('network'));
    await openForm();
    await fill('72,5', '05/12/2026');

    await fireEvent.press(screen.getByTestId('weight-save'));

    expect(await screen.findByText(errorsTexts.network)).toBeOnTheScreen();
    expect(screen.getByTestId('weight-value')).toHaveDisplayValue('72,5');
    expect(screen.getByTestId('weight-date')).toHaveDisplayValue('05/12/2026');
    expect(screen).toHavePathname('/client/weight/new');
    await fireEvent.press(
      within(screen.getByTestId('toast')).getByRole('button', { name: 'Reintentar' }),
    );

    await waitFor(() => {
      expect(repo.saveWeight).toHaveBeenCalledTimes(2);
    });
    expect(repo.saveWeight).toHaveBeenLastCalledWith(
      expect.objectContaining({ localDate: '2026-12-05', valueKg: 72.5 }),
    );
    await waitFor(() => {
      expect(screen).toHavePathname('/client/progress');
    });
  });

  it('un conflicto (otro dispositivo guardó ese día) lo dice y no ofrece reintentar lo mismo', async () => {
    repo.saveWeight.mockRejectedValueOnce(new AppError('conflict'));
    await openForm();
    await fill('72');

    await fireEvent.press(screen.getByTestId('weight-save'));

    expect(await screen.findByText(errorsTexts.conflict)).toBeOnTheScreen();
    expect(
      within(screen.getByTestId('toast')).queryByRole('button', { name: 'Reintentar' }),
    ).toBeNull();
    expect(screen.getByTestId('weight-value')).toHaveDisplayValue('72');
  });

  it('si se sale mientras guarda y falla, el aviso sale igualmente', async () => {
    let fail: (error: unknown) => void = () => undefined;
    repo.saveWeight.mockReturnValue(
      new Promise<void>((_resolve, reject) => {
        fail = reject;
      }),
    );
    await openForm();
    await fill('72');
    await fireEvent.press(screen.getByTestId('weight-save'));
    await waitFor(() => {
      expect(screen.getByTestId('weight-save')).toBeBusy();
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
    repo.saveWeight.mockReturnValue(
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
    );
    await openForm();
    await fill('72');
    await fireEvent.press(screen.getByTestId('weight-save'));
    await waitFor(() => {
      expect(screen.getByTestId('weight-save')).toBeBusy();
    });
    await testRouter.back();
    await waitFor(() => {
      expect(screen).toHavePathname('/client/progress');
    });
    const reads = repo.weightHistory.mock.calls.length;

    await act(async () => {
      finish();
    });
    await jest.advanceTimersByTimeAsync(0);

    expect(screen).toHavePathname('/client/progress');
    // Guardar en la cola no relee: el servidor aún no tiene el peso y lo pisaría (se relee al vaciarse la cola).
    expect(repo.weightHistory.mock.calls.length).toBe(reads);
  });

  it('abierto sin pantalla anterior, al guardar lleva a «Progreso»', async () => {
    await openClient();
    await testRouter.replace('/client/weight/new');
    await waitFor(() => {
      expect(screen).toHavePathname('/client/weight/new');
    });
    await fill('72');

    await fireEvent.press(await screen.findByTestId('weight-save'));

    await waitFor(() => {
      expect(screen).toHavePathname('/client/progress');
    });
    expect(repo.saveWeight).toHaveBeenCalledTimes(1);
  });
});
