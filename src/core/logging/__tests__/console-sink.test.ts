import { consoleSink } from '../console-sink';

afterEach(() => {
  jest.restoreAllMocks();
});

describe('consoleSink', () => {
  it('en desarrollo escribe cada nivel en su método de la consola', () => {
    const log = jest.spyOn(console, 'log').mockImplementation(() => undefined);
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const error = jest.spyOn(console, 'error').mockImplementation(() => undefined);

    consoleSink({ level: 'debug', event: 'a.debug', fields: {} });
    consoleSink({ level: 'info', event: 'a.info', fields: {} });
    consoleSink({ level: 'warn', event: 'a.warn', fields: {} });
    consoleSink({ level: 'error', event: 'a.error', fields: { code: 'network' } });

    expect(log).toHaveBeenCalledTimes(2);
    expect(warn).toHaveBeenCalledWith('[warn] a.warn', {});
    expect(error).toHaveBeenCalledWith('[error] a.error', { code: 'network' });
  });

  it('enseña también el error original (solo en desarrollo)', () => {
    const error = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const original = new Error('detalle');

    consoleSink({ level: 'error', event: 'a.error', fields: {}, error: original });

    expect(error).toHaveBeenCalledWith('[error] a.error', {}, original);
  });

  it('con `__DEV__` falso (un build de producción) no escribe nada', () => {
    const globals = globalThis as { __DEV__?: boolean };
    const original = globals.__DEV__;
    globals.__DEV__ = false;
    const error = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);

    try {
      consoleSink({ level: 'error', event: 'a.error', fields: {}, error: new Error('x') });
      consoleSink({ level: 'warn', event: 'a.warn', fields: {} });
    } finally {
      globals.__DEV__ = original;
    }

    expect(error).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });
});
