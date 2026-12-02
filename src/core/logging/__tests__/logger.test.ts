import { AppError } from '@/core/errors';

import { addLogSink, logger, resetLogSinks, type LogRecord } from '../logger';

let records: LogRecord[];

beforeEach(() => {
  records = [];
  addLogSink((record) => {
    records.push(record);
  });
});

afterEach(() => {
  resetLogSinks();
});

describe('logger', () => {
  it('manda a cada destino el nivel, el evento y los campos filtrados', () => {
    logger.info('sync.flushed', { count: 3, durationMs: 120 });

    expect(records).toEqual([
      { level: 'info', event: 'sync.flushed', fields: { count: 3, durationMs: 120 } },
    ]);
  });

  it('cada nivel llega con el suyo', () => {
    logger.debug('a.debug');
    logger.info('a.info');
    logger.warn('a.warn');
    logger.error('a.error');

    expect(records.map((record) => record.level)).toEqual(['debug', 'info', 'warn', 'error']);
  });

  it('descarta las claves y los valores que no están permitidos', () => {
    // El tipo ya lo impide: el `as` simula una llamada que lo esquiva.
    logger.info('sync.flushed', {
      code: 'María López',
      weight: 72.5,
      email: 'maria@ejemplo.com',
      count: 2,
    } as never);

    expect(records[0]?.fields).toEqual({ count: 2 });
  });

  it('sustituye un evento que no es «dominio.accion» por log.invalid_event', () => {
    logger.warn('Pesó 72,5 kg');

    expect(records[0]?.event).toBe('log.invalid_event');
  });

  it('con un error, saca sus campos y le pasa el original al destino (hace falta la traza)', () => {
    const error = new AppError('network', { source: 'network' });
    logger.error('ui.error_boundary', error);

    expect(records[0]).toMatchObject({
      level: 'error',
      event: 'ui.error_boundary',
      fields: { code: 'network', kind: 'network', retryable: true, source: 'network' },
    });
    expect(records[0]?.error).toBe(error);
  });

  it('los campos de la llamada completan y pisan los del error', () => {
    logger.error('sync.failed', new AppError('server'), { code: 'sync_failed', attempt: 2 });

    expect(records[0]?.fields).toMatchObject({ code: 'sync_failed', kind: 'server', attempt: 2 });
  });

  it('el mensaje de un error cualquiera no entra en los campos', () => {
    logger.warn('boot.fonts_failed', new Error('No se pudo cargar a María, 72,5 kg'));

    expect(records[0]?.fields).toEqual({ name: 'Error' });
    expect(JSON.stringify(records[0]?.fields)).not.toMatch(/María|72/u);
  });

  it('sin error no hay clave `error` en el registro', () => {
    logger.warn('boot.slow');

    expect(records[0]).not.toHaveProperty('error');
  });

  it('un destino que falla no rompe la app ni a los demás destinos', () => {
    addLogSink(() => {
      throw new Error('el destino falló');
    });
    const later: string[] = [];
    addLogSink((record) => {
      later.push(record.event);
    });

    expect(() => {
      logger.error('a.error');
    }).not.toThrow();
    expect(later).toEqual(['a.error']);
  });

  it('addLogSink devuelve la función que quita el destino', () => {
    const seen: string[] = [];
    const remove = addLogSink((record) => {
      seen.push(record.event);
    });

    logger.info('a.first');
    remove();
    logger.info('a.second');

    expect(seen).toEqual(['a.first']);
  });

  it('sin destinos no hace nada', () => {
    resetLogSinks();

    expect(() => {
      logger.error('a.error', new Error('x'));
    }).not.toThrow();
  });
});
