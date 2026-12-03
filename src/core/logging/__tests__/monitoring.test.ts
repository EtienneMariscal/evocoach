import * as Sentry from '@sentry/react-native';

import { resetLogContext, setLogContext } from '../context';
import { logger, resetLogSinks } from '../logger';
import { resetMonitoringForTests, startMonitoring } from '../monitoring';

// El SDK es un módulo nativo: las pruebas no lo cargan.
jest.mock('@sentry/react-native', () => ({
  init: jest.fn(),
  addBreadcrumb: jest.fn(),
  captureException: jest.fn(),
  captureMessage: jest.fn(),
  setTag: jest.fn(),
  withScope: jest.fn((callback: (scope: unknown) => void) => {
    callback({ setTag: jest.fn(), setContext: jest.fn() });
  }),
}));

const EU_DSN = 'https://clave123@o4500.ingest.de.sentry.io/4501';
const US_DSN = 'https://clave123@o4500.ingest.us.sentry.io/4501';
const original = process.env.EXPO_PUBLIC_SENTRY_DSN;
let warnSpy: jest.SpyInstance;

beforeEach(() => {
  jest.clearAllMocks();
  resetMonitoringForTests();
  resetLogSinks();
  resetLogContext();
  delete process.env.EXPO_PUBLIC_SENTRY_DSN;
  warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  jest.restoreAllMocks();
  resetLogSinks();
  if (original === undefined) {
    delete process.env.EXPO_PUBLIC_SENTRY_DSN;
  } else {
    process.env.EXPO_PUBLIC_SENTRY_DSN = original;
  }
});

describe('startMonitoring', () => {
  it('sin DSN (desarrollo) no inicia Sentry y no envía nada', () => {
    startMonitoring();
    logger.error('a.error', new Error('x'));

    expect(Sentry.init).not.toHaveBeenCalled();
    expect(Sentry.captureException).not.toHaveBeenCalled();
  });

  it('sin DSN el registro sí llega a la consola de desarrollo', () => {
    startMonitoring();
    logger.warn('boot.fonts_failed');

    expect(warnSpy).toHaveBeenCalledWith('[warn] boot.fonts_failed', {});
  });

  it('con el DSN de la UE inicia Sentry con el entorno de la variante y envía los errores', () => {
    process.env.EXPO_PUBLIC_SENTRY_DSN = EU_DSN;
    startMonitoring();

    expect(Sentry.init).toHaveBeenCalledTimes(1);
    expect(Sentry.init).toHaveBeenCalledWith(
      expect.objectContaining({ dsn: EU_DSN, environment: 'development' }),
    );

    const error = new Error('x');
    logger.error('a.error', error);
    expect(Sentry.captureException).toHaveBeenCalledWith(error);
  });

  it('rechaza un DSN que no es de la UE: no inicia Sentry', () => {
    process.env.EXPO_PUBLIC_SENTRY_DSN = US_DSN;
    startMonitoring();
    logger.error('a.error', new Error('x'));

    expect(Sentry.init).not.toHaveBeenCalled();
    expect(Sentry.captureException).not.toHaveBeenCalled();
  });

  it('es idempotente: llamarlo dos veces inicia Sentry una sola vez', () => {
    process.env.EXPO_PUBLIC_SENTRY_DSN = EU_DSN;
    startMonitoring();
    startMonitoring();

    expect(Sentry.init).toHaveBeenCalledTimes(1);
    logger.error('a.error', new Error('x'));
    expect(Sentry.captureException).toHaveBeenCalledTimes(1);
  });

  describe('etiqueta de rol', () => {
    it('pasa a Sentry el rol que se fija después de arrancar y lo quita al perderlo', () => {
      process.env.EXPO_PUBLIC_SENTRY_DSN = EU_DSN;
      startMonitoring();
      (Sentry.setTag as jest.Mock).mockClear();

      setLogContext({ role: 'professional' });
      expect(Sentry.setTag).toHaveBeenLastCalledWith('role', 'professional');

      setLogContext({ role: null });
      expect(Sentry.setTag).toHaveBeenLastCalledWith('role', undefined);
    });

    it('aplica el rol que ya estaba fijado cuando Sentry arranca', () => {
      process.env.EXPO_PUBLIC_SENTRY_DSN = EU_DSN;
      setLogContext({ role: 'client' });

      startMonitoring();

      expect(Sentry.setTag).toHaveBeenCalledWith('role', 'client');
    });

    it('sin DSN no toca Sentry aunque cambie el rol', () => {
      startMonitoring();

      setLogContext({ role: 'client' });

      expect(Sentry.setTag).not.toHaveBeenCalled();
    });
  });

  it('si Sentry falla al iniciar no lanza, no lo añade como destino y deja constancia en la consola', () => {
    process.env.EXPO_PUBLIC_SENTRY_DSN = EU_DSN;
    (Sentry.init as jest.Mock).mockImplementationOnce(() => {
      throw new Error('módulo nativo no disponible');
    });

    expect(() => {
      startMonitoring();
    }).not.toThrow();
    logger.error('a.error', new Error('x'));

    expect(Sentry.captureException).not.toHaveBeenCalled();
    expect(warnSpy).toHaveBeenCalledWith(
      '[warn] monitoring.init_failed',
      { name: 'Error' },
      expect.any(Error),
    );
  });
});
