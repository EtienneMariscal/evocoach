import { AppError } from '@/core/errors';

import {
  REDACTED,
  describeError,
  isSafeToken,
  isValidEvent,
  safeText,
  sanitizeEvent,
  sanitizeFields,
} from '../redact';

describe('sanitizeEvent', () => {
  it.each(['boot.fonts_failed', 'ui.error_boundary', 'dev.monitoring_check_raw', 'a.b.c'])(
    'deja pasar %s',
    (event) => {
      expect(isValidEvent(event)).toBe(true);
      expect(sanitizeEvent(event)).toBe(event);
    },
  );

  it.each([
    'sin_punto',
    'Boot.Fonts',
    'boot.fonts failed',
    'María López pesa 72,5',
    'boot.',
    '.boot',
    '',
    `a.${'b'.repeat(70)}`,
    42,
    undefined,
    null,
  ])('sustituye %p por log.invalid_event: un evento no es texto libre', (event) => {
    expect(isValidEvent(event)).toBe(false);
    expect(sanitizeEvent(event)).toBe('log.invalid_event');
  });
});

describe('sanitizeFields', () => {
  it('deja pasar los campos permitidos con la forma esperada', () => {
    expect(
      sanitizeFields({
        code: 'invitation_expired',
        kind: 'conflict',
        source: 'postgrest',
        name: 'AuthApiError',
        reason: 'timeout',
        serverCode: '42501',
        status: 503,
        attempt: 2,
        count: 3,
        durationMs: 1200,
        retryable: true,
      }),
    ).toEqual({
      code: 'invitation_expired',
      kind: 'conflict',
      source: 'postgrest',
      name: 'AuthApiError',
      reason: 'timeout',
      serverCode: '42501',
      status: 503,
      attempt: 2,
      count: 3,
      durationMs: 1200,
      retryable: true,
    });
  });

  it('descarta las claves que no están en la lista, aunque lleven un valor inocuo', () => {
    expect(
      sanitizeFields({ code: 'network', email: 'persona', weight: 72, notes: 'ok', userId: 'abc' }),
    ).toEqual({ code: 'network' });
  });

  it.each([
    ['una frase', 'María López'],
    ['un correo', 'maria@ejemplo.com'],
    ['un número como texto', '72.5'],
    ['una cifra suelta', '72'],
    ['un texto con coma', '72,5 kg'],
    ['una cadena larga', 'a'.repeat(80)],
    ['vacío', ''],
  ])('descarta %s en un campo de texto', (_label, value) => {
    expect(sanitizeFields({ code: value, name: value, reason: value })).toEqual({});
  });

  it('admite cifras al principio solo en serverCode (SQLSTATE)', () => {
    expect(sanitizeFields({ serverCode: '23505' })).toEqual({ serverCode: '23505' });
    expect(sanitizeFields({ code: '23505' })).toEqual({});
    expect(sanitizeFields({ serverCode: 'con espacio' })).toEqual({});
  });

  it.each([
    ['un decimal', 72.5],
    ['un negativo', -1],
    ['NaN', Number.NaN],
    ['infinito', Number.POSITIVE_INFINITY],
    ['demasiado grande', 4_000_000],
    ['un texto', '503'],
  ])('descarta %s en un campo numérico', (_label, value) => {
    expect(sanitizeFields({ status: value })).toEqual({});
  });

  it('descarta objetos, listas y valores que no son del tipo del campo', () => {
    expect(
      sanitizeFields({ code: { a: 'b' }, name: ['x'], retryable: 'true', count: true }),
    ).toEqual({});
  });

  it.each([undefined, null, 'texto', 42, true])('con %p devuelve un objeto vacío', (input) => {
    expect(sanitizeFields(input)).toEqual({});
  });
});

describe('safeText / isSafeToken', () => {
  it('deja pasar una sola «palabra» de identificador', () => {
    expect(safeText('invalid_credentials')).toBe('invalid_credentials');
    expect(safeText('TypeError')).toBe('TypeError');
    expect(isSafeToken('boot.fonts_failed')).toBe(true);
  });

  it.each([
    'Cannot read property weight of undefined',
    "Cannot read property 'weight'",
    'nombre@ejemplo.com',
    'Prueba: 72,5 kg',
    '',
  ])('oculta %p', (text) => {
    expect(safeText(text)).toBe(REDACTED);
    expect(isSafeToken(text)).toBe(false);
  });

  it('oculta lo que no es un texto', () => {
    expect(safeText(undefined)).toBe(REDACTED);
    expect(safeText(404)).toBe(REDACTED);
    expect(isSafeToken(null)).toBe(false);
  });
});

describe('describeError', () => {
  it('de un AppError saca su código, tipo y la cause (que ya solo lleva identificadores)', () => {
    const error = new AppError('server', {
      source: 'postgrest',
      name: 'PostgrestError',
      code: 'XX000',
      status: 500,
    });

    expect(describeError(error)).toEqual({
      code: 'server',
      kind: 'server',
      retryable: true,
      source: 'postgrest',
      name: 'PostgrestError',
      serverCode: 'XX000',
      status: 500,
    });
  });

  it('de un AppError sin cause solo saca su código, tipo y si se puede reintentar', () => {
    expect(describeError(new AppError('forbidden'))).toEqual({
      code: 'forbidden',
      kind: 'forbidden',
      retryable: false,
    });
  });

  it('de cualquier otro error saca solo el nombre de su clase, nunca el mensaje', () => {
    const error = new TypeError('María López, 72,5 kg, maria@ejemplo.com');
    const fields = describeError(error);

    expect(fields).toEqual({ name: 'TypeError' });
    expect(JSON.stringify(fields)).not.toMatch(/María|72|@/u);
  });

  it('un nombre de clase raro (con datos) tampoco sale', () => {
    const error = new Error('x');
    error.name = 'Error de María López';

    expect(describeError(error)).toEqual({});
  });

  it('de lo que no es un error no saca nada', () => {
    expect(describeError('un texto con datos')).toEqual({});
    expect(describeError({ message: 'María' })).toEqual({});
    expect(describeError(undefined)).toEqual({});
  });
});
