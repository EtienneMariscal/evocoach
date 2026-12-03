import * as Sentry from '@sentry/react-native';

import { applySentryContext } from '../context';
import { initSentry } from '../init';
import { scrubBreadcrumb, scrubEvent } from '../scrub';
import { sentrySink } from '../sink';

const mockScope = { setTag: jest.fn(), setContext: jest.fn() };

// El SDK es un módulo nativo: las pruebas no lo cargan.
jest.mock('@sentry/react-native', () => ({
  init: jest.fn(),
  addBreadcrumb: jest.fn(),
  captureException: jest.fn(),
  captureMessage: jest.fn(),
  setTag: jest.fn(),
  withScope: jest.fn((callback: (scope: unknown) => void) => {
    callback(mockScope);
  }),
}));

beforeEach(() => {
  jest.clearAllMocks();
});

describe('sentrySink', () => {
  it('debug no sale del dispositivo', () => {
    sentrySink({ level: 'debug', event: 'a.debug', fields: { count: 1 } });

    expect(Sentry.addBreadcrumb).not.toHaveBeenCalled();
    expect(Sentry.captureException).not.toHaveBeenCalled();
    expect(Sentry.captureMessage).not.toHaveBeenCalled();
  });

  it.each([
    ['info', 'info'],
    ['warn', 'warning'],
  ] as const)('%s queda como miga de pan, sin crear un evento', (level, sentryLevel) => {
    sentrySink({ level, event: 'boot.slow', fields: { durationMs: 900 } });

    expect(Sentry.addBreadcrumb).toHaveBeenCalledWith({
      category: 'app',
      level: sentryLevel,
      message: 'boot.slow',
      data: { durationMs: 900 },
    });
    expect(Sentry.captureException).not.toHaveBeenCalled();
  });

  it('error con un Error envía la excepción con el evento como etiqueta y los campos como contexto', () => {
    const error = new Error('detalle que limpia beforeSend');
    sentrySink({ level: 'error', event: 'ui.error_boundary', fields: { name: 'Error' }, error });

    expect(mockScope.setTag).toHaveBeenCalledWith('log_event', 'ui.error_boundary');
    expect(mockScope.setContext).toHaveBeenCalledWith('log', { name: 'Error' });
    expect(Sentry.captureException).toHaveBeenCalledWith(error);
    expect(Sentry.captureMessage).not.toHaveBeenCalled();
  });

  it.each([
    ['sin error', undefined],
    ['con algo que no es un Error', 'María López pesa 72,5'],
  ])('error %s envía solo el nombre del evento', (_label, error) => {
    sentrySink({ level: 'error', event: 'dev.test', fields: {}, error });

    expect(Sentry.captureMessage).toHaveBeenCalledWith('dev.test', 'error');
    expect(Sentry.captureException).not.toHaveBeenCalled();
    expect(JSON.stringify((Sentry.captureMessage as jest.Mock).mock.calls)).not.toMatch(/María/u);
  });
});

describe('applySentryContext', () => {
  it.each(['professional', 'client'] as const)('anota el rol «%s» como etiqueta', (role) => {
    applySentryContext({ role });

    expect(Sentry.setTag).toHaveBeenCalledWith('role', role);
  });

  it('sin rol quita la etiqueta en vez de dejar la anterior', () => {
    applySentryContext({ role: null });

    expect(Sentry.setTag).toHaveBeenCalledWith('role', undefined);
  });

  it('el rol sobrevive a la limpieza de eventos (es una etiqueta de identificador)', () => {
    const cleaned = scrubEvent({ type: undefined, tags: { role: 'professional' } });

    expect(cleaned.tags).toEqual({ role: 'professional' });
  });
});

describe('initSentry', () => {
  function initOptions(): Record<string, unknown> {
    initSentry({ dsn: 'https://clave@o1.ingest.de.sentry.io/2', environment: 'staging' });
    return (Sentry.init as jest.Mock).mock.calls[0]?.[0] as Record<string, unknown>;
  }

  it('usa el DSN y el entorno recibidos', () => {
    expect(initOptions()).toMatchObject({
      dsn: 'https://clave@o1.ingest.de.sentry.io/2',
      environment: 'staging',
    });
  });

  it('desactiva todo lo que podría recoger datos de salud o personales', () => {
    expect(initOptions()).toMatchObject({
      sendDefaultPii: false,
      enableLogs: false,
      attachScreenshot: false,
      attachViewHierarchy: false,
      enableUserInteractionTracing: false,
      enableCaptureFailedRequests: false,
      enableAutoPerformanceTracing: false,
      enableNetworkEventBreadcrumbs: false,
      enableSystemEventBreadcrumbs: false,
      enableAppComponentBreadcrumbs: false,
    });
  });

  it('no activa repetición de sesión, comentarios, trazas ni perfiles', () => {
    const keys = Object.keys(initOptions());

    for (const forbidden of [
      'replaysSessionSampleRate',
      'replaysOnErrorSampleRate',
      'tracesSampleRate',
      'tracesSampler',
      'profilesSampleRate',
    ]) {
      expect(keys).not.toContain(forbidden);
    }
  });

  it('no fija `release` ni `dist`: usa los del binario, los mismos de los sourcemaps', () => {
    const keys = Object.keys(initOptions());

    expect(keys).not.toContain('release');
    expect(keys).not.toContain('dist');
  });

  it('todo evento y toda miga pasan por la limpieza', () => {
    const options = initOptions();

    expect(options.beforeSend).toBe(scrubEvent);
    expect(options.beforeBreadcrumb).toBe(scrubBreadcrumb);
  });

  it('quita las integraciones que recogen la URL, pantallas y jerarquía de vistas', () => {
    const integrations = initOptions().integrations as (
      defaults: { name: string }[],
    ) => { name: string }[];
    const kept = integrations([
      { name: 'HttpContext' },
      { name: 'Screenshot' },
      { name: 'ViewHierarchy' },
      { name: 'MobileReplay' },
      { name: 'Dedupe' },
      { name: 'ReactNativeErrorHandlers' },
    ]);

    expect(kept.map((integration) => integration.name)).toEqual([
      'Dedupe',
      'ReactNativeErrorHandlers',
    ]);
  });
});
