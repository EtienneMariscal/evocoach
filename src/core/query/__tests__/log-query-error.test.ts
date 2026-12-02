import { AppError, ERROR_CATALOG, type AppErrorCode, type ErrorKind } from '@/core/errors';
import { addLogSink, resetLogSinks, type LogLevel, type LogRecord } from '@/core/logging';

import { logQueryError } from '../log-query-error';

const records: LogRecord[] = [];

beforeEach(() => {
  records.length = 0;
  resetLogSinks();
  addLogSink((record) => records.push(record));
});

afterEach(() => {
  resetLogSinks();
});

/** La política escrita a mano (ADR 0023): si cambia, esta tabla cambia a propósito. */
const EXPECTED_LEVEL: Readonly<Record<ErrorKind, LogLevel>> = {
  network: 'debug',
  rate_limited: 'warn',
  auth: 'warn',
  forbidden: 'warn',
  not_found: 'warn',
  conflict: 'warn',
  validation: 'warn',
  server: 'error',
  unknown: 'error',
};

const CODES = Object.keys(ERROR_CATALOG) as AppErrorCode[];

describe('logQueryError', () => {
  it.each(CODES)('el código «%s» se registra con el nivel de su tipo', (code) => {
    logQueryError(new AppError(code));

    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({
      level: EXPECTED_LEVEL[ERROR_CATALOG[code].kind],
      event: 'query.failed',
      fields: { code, kind: ERROR_CATALOG[code].kind },
    });
  });

  it('un `fetch` roto (no es un AppError) cuenta como fallo de red: solo consola de desarrollo', () => {
    logQueryError(new TypeError('Network request failed'));

    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ level: 'debug', fields: { code: 'network' } });
  });

  it('un error cualquiera cuenta como desconocido y llega a Sentry como error', () => {
    logQueryError(new RangeError('algo raro'));

    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ level: 'error', fields: { code: 'unknown' } });
  });

  it('no deja pasar el mensaje del error original ni lo que lleve (datos de salud)', () => {
    logQueryError(new Error('peso 72,5 kg de María López'));
    logQueryError({ code: '23505', message: 'Key (email)=(maria@ejemplo.com) already exists' });

    const serialized = JSON.stringify(
      records.map((record) => ({ ...record, error: String(record.error) })),
    );
    expect(serialized).not.toMatch(/María|72,5|ejemplo\.com/u);
  });
});
