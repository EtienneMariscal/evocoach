import errors from '@/core/i18n/locales/es/errors.json';

import {
  ERROR_CATALOG,
  ERROR_KINDS,
  errorKindOf,
  errorMessageKey,
  isAppErrorCode,
  isRetryableCode,
  type AppErrorCode,
} from '../catalog';

const CODES = Object.keys(ERROR_CATALOG) as AppErrorCode[];

describe('el catálogo de errores', () => {
  it('cada código tiene su texto en errors.json y cada texto, su código', () => {
    // `errors:<código>` se compone en tiempo de ejecución (`t(\`errors:${code}\`)`): `npm run i18n:check` no lo puede ver,
    // así que esta prueba es la que impide un código sin texto o un texto huérfano.
    expect([...CODES].sort()).toEqual(Object.keys(errors).sort());
  });

  it('cada código tiene un tipo conocido', () => {
    for (const code of CODES) {
      expect(ERROR_KINDS).toContain(errorKindOf(code));
    }
  });

  it('hay un código genérico por cada tipo', () => {
    for (const kind of ERROR_KINDS) {
      expect(CODES).toContain(kind);
      expect(errorKindOf(kind)).toBe(kind);
    }
  });

  it('solo es pasajero (se puede reintentar) lo de la red, el servidor, el guardado local, abrir o preparar una foto y activar los avisos', () => {
    const retryable = CODES.filter(isRetryableCode);
    expect(retryable.sort()).toEqual([
      'local_storage',
      'network',
      'photo_processing_failed',
      'photo_unavailable',
      'push_unavailable',
      'server',
    ]);
  });

  it('`auth` es solo «la sesión ya no vale»: las credenciales malas son un dato inválido', () => {
    expect(CODES.filter((code) => errorKindOf(code) === 'auth')).toEqual(['auth']);
    expect(errorKindOf('invalid_credentials')).toBe('validation');
  });

  it('isAppErrorCode solo acepta los códigos del catálogo', () => {
    expect(isAppErrorCode('network')).toBe(true);
    expect(isAppErrorCode('invitation_expired')).toBe(true);
    expect(isAppErrorCode('algo_nuevo')).toBe(false);
    expect(isAppErrorCode(undefined)).toBe(false);
    expect(isAppErrorCode(42)).toBe(false);
  });

  it('un valor como «constructor» no coincide con algo heredado de Object', () => {
    expect(isAppErrorCode('constructor')).toBe(false);
    expect(isAppErrorCode('toString')).toBe(false);
    expect(isAppErrorCode('__proto__')).toBe(false);
  });

  it('la clave de i18n de un código es errors:<código>', () => {
    expect(errorMessageKey('forbidden')).toBe('errors:forbidden');
  });
});
