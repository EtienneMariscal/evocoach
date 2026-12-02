import {
  AuthApiError,
  AuthRetryableFetchError,
  AuthSessionMissingError,
  AuthWeakPasswordError,
} from '@supabase/supabase-js';

import { classifyAuthError } from '../auth-error';

describe('classifyAuthError', () => {
  it.each([
    ['invalid_credentials', 'invalid_credentials'],
    ['email_not_confirmed', 'email_not_confirmed'],
    ['user_already_exists', 'email_exists'],
    ['email_exists', 'email_exists'],
    ['weak_password', 'weak_password'],
    ['same_password', 'same_password'],
    ['otp_expired', 'invalid_code'],
    ['over_email_send_rate_limit', 'rate_limited'],
    ['over_request_rate_limit', 'rate_limited'],
    ['session_expired', 'auth'],
    ['session_not_found', 'auth'],
  ] as const)('el código del servidor «%s» es «%s»', (code, expected) => {
    expect(classifyAuthError({ code, status: 400 })).toBe(expected);
  });

  it('un fallo de red es «network»', () => {
    expect(classifyAuthError({ name: 'AuthRetryableFetchError', status: 0 })).toBe('network');
  });

  it('no haber sesión al cambiar la contraseña es «auth»', () => {
    expect(classifyAuthError({ name: 'AuthSessionMissingError', status: 400 })).toBe('auth');
  });

  it('un 429 sin código conocido es «rate_limited»', () => {
    expect(classifyAuthError({ status: 429 })).toBe('rate_limited');
  });

  it('lo que no se conoce es «unknown»', () => {
    expect(classifyAuthError({ code: 'algo_nuevo', status: 500 })).toBe('unknown');
    expect(classifyAuthError({})).toBe('unknown');
  });

  it('un código como «constructor» no se confunde con una entrada de la tabla', () => {
    expect(classifyAuthError({ code: 'constructor' })).toBe('unknown');
    expect(classifyAuthError({ code: 'toString' })).toBe('unknown');
  });

  it('el código del servidor manda sobre el tipo de error', () => {
    expect(
      classifyAuthError({ name: 'AuthRetryableFetchError', code: 'invalid_credentials' }),
    ).toBe('invalid_credentials');
  });

  // Los errores REALES de supabase-js (con los nombres, códigos y estados que devolvió el servidor local al probarlos): si la
  // librería cambia alguno, esta prueba lo dice antes que la pantalla.
  it.each([
    [
      'credenciales malas',
      new AuthApiError('x', 400, 'invalid_credentials'),
      'invalid_credentials',
    ],
    [
      'correo sin verificar',
      new AuthApiError('x', 400, 'email_not_confirmed'),
      'email_not_confirmed',
    ],
    ['correo ya registrado', new AuthApiError('x', 422, 'user_already_exists'), 'email_exists'],
    ['código malo o caducado', new AuthApiError('x', 403, 'otp_expired'), 'invalid_code'],
    ['misma contraseña', new AuthApiError('x', 422, 'same_password'), 'same_password'],
    [
      'reenvío demasiado seguido',
      new AuthApiError('x', 429, 'over_email_send_rate_limit'),
      'rate_limited',
    ],
    ['contraseña débil', new AuthWeakPasswordError('x', 422, ['length']), 'weak_password'],
    ['sin red', new AuthRetryableFetchError('x', 0), 'network'],
    ['sin sesión', new AuthSessionMissingError(), 'auth'],
  ] as const)('el error real de supabase-js «%s» es «%s»', (_name, error, expected) => {
    expect(classifyAuthError(error)).toBe(expected);
  });
});
