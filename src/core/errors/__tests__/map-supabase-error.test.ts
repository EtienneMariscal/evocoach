import {
  AuthApiError,
  AuthInvalidJwtError,
  AuthRetryableFetchError,
  AuthSessionMissingError,
  AuthWeakPasswordError,
  FunctionsFetchError,
  FunctionsHttpError,
  FunctionsRelayError,
  PostgrestError,
  StorageApiError,
} from '@supabase/supabase-js';

import { AppError } from '../app-error';
import { mapResultError, mapSupabaseError, toAppError } from '../map-supabase-error';

const codeOf = (error: unknown) => mapSupabaseError(error).code;

describe('mapSupabaseError · Supabase Auth', () => {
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
    ['over_sms_send_rate_limit', 'rate_limited'],
    ['session_expired', 'auth'],
    ['session_not_found', 'auth'],
    ['refresh_token_not_found', 'auth'],
    ['refresh_token_already_used', 'auth'],
    ['bad_jwt', 'auth'],
    ['user_not_found', 'auth'],
    ['validation_failed', 'validation'],
    ['signup_disabled', 'forbidden'],
    ['unexpected_failure', 'server'],
  ] as const)('el código del servidor «%s» es «%s»', (code, expected) => {
    expect(codeOf({ code, status: 400 })).toBe(expected);
  });

  it('un fallo de red es «network»', () => {
    expect(codeOf({ name: 'AuthRetryableFetchError', status: 0 })).toBe('network');
  });

  it('no haber sesión al cambiar la contraseña es «auth»', () => {
    expect(codeOf({ name: 'AuthSessionMissingError', status: 400 })).toBe('auth');
  });

  it('el código del servidor manda sobre el tipo de error', () => {
    expect(codeOf({ name: 'AuthRetryableFetchError', code: 'invalid_credentials' })).toBe(
      'invalid_credentials',
    );
  });

  it('un código desconocido se resuelve por el estado HTTP', () => {
    expect(codeOf({ code: 'algo_nuevo', status: 429 })).toBe('rate_limited');
    expect(codeOf({ code: 'algo_nuevo', status: 500 })).toBe('server');
    expect(codeOf({ code: 'algo_nuevo', status: 418 })).toBe('unknown');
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
    ['JWT inválido', new AuthInvalidJwtError('x'), 'auth'],
  ] as const)('el error real de supabase-js «%s» es «%s»', (_name, error, expected) => {
    expect(codeOf(error)).toBe(expected);
  });
});

describe('mapSupabaseError · PostgREST y RPC', () => {
  it.each([
    'already_onboarded',
    'rate_limited',
    'forbidden',
    'invalid_onboarding',
    'not_linked',
    'conflict',
    'plan_empty',
    'invalid_plan_state',
    'limit_reached',
  ] as const)('el mensaje estable «%s» de una RPC es su código', (message) => {
    expect(codeOf({ code: 'P0001', message })).toBe(message);
  });

  it('un mensaje estable manda sobre su SQLSTATE', () => {
    expect(codeOf({ code: '42501', message: 'forbidden' })).toBe('forbidden');
    expect(codeOf({ code: '23505', message: 'conflict' })).toBe('conflict');
    expect(codeOf({ code: '23514', message: 'invalid_onboarding' })).toBe('invalid_onboarding');
  });

  it('sin red (código vacío) es network', () => {
    expect(
      codeOf({ code: '', message: 'TypeError: Network request failed', details: 'at fetch' }),
    ).toBe('network');
  });

  it('sin sesión (42501 «permission denied») o con el JWT caducado es auth', () => {
    expect(codeOf({ code: '42501', message: 'permission denied for function' })).toBe('auth');
    expect(codeOf({ code: 'PGRST301', message: 'JWT expired' })).toBe('auth');
    expect(codeOf({ code: 'PGRST302', message: 'Anonymous access is disabled' })).toBe('auth');
  });

  it('con sesión, una política de RLS que rechaza es forbidden', () => {
    expect(
      codeOf({
        code: '42501',
        message: 'new row violates row-level security policy for table "x"',
      }),
    ).toBe('forbidden');
  });

  it.each([
    ['23505', 'conflict'],
    ['23503', 'conflict'],
    ['23514', 'validation'],
    ['23502', 'validation'],
    ['22P02', 'validation'],
    ['22003', 'validation'],
    ['55000', 'conflict'],
    ['08006', 'server'],
    ['40001', 'server'],
    ['40P01', 'server'],
    ['42P01', 'server'],
    ['42883', 'server'],
    ['53300', 'server'],
    ['57014', 'server'],
    ['XX000', 'server'],
    ['P0001', 'unknown'],
  ] as const)('el SQLSTATE «%s» es «%s»', (code, expected) => {
    expect(codeOf({ code, message: 'texto del servidor' })).toBe(expected);
  });

  it.each([
    ['PGRST116', 'not_found'],
    ['PGRST100', 'validation'],
    ['PGRST102', 'validation'],
    ['PGRST000', 'server'],
    ['PGRST003', 'server'],
    ['PGRST200', 'server'],
    ['PGRST202', 'server'],
    ['PGRST205', 'server'],
    ['PGRST301', 'auth'],
    ['PGRST303', 'auth'],
    ['PGRST999', 'unknown'],
  ] as const)('el código de PostgREST «%s» es «%s»', (code, expected) => {
    expect(codeOf({ code, message: 'texto del servidor' })).toBe(expected);
  });

  it('el error real de postgrest-js se reconoce', () => {
    const rls = new PostgrestError({
      message: 'new row violates row-level security policy for table "client_profiles"',
      details: '',
      hint: '',
      code: '42501',
    });
    expect(codeOf(rls)).toBe('forbidden');
    expect(mapSupabaseError(rls).cause?.source).toBe('postgrest');
  });

  it('un mensaje o un código como «constructor» no coincide con algo heredado de Object', () => {
    expect(codeOf({ code: 'XX000', message: 'constructor' })).toBe('server');
    expect(codeOf({ code: 'P0001', message: 'toString' })).toBe('unknown');
    expect(codeOf({ code: 'constructor' })).toBe('unknown');
    expect(codeOf({ message: '__proto__' })).toBe('unknown');
  });
});

describe('mapSupabaseError · Storage y Edge Functions', () => {
  it.each([
    [400, 'validation'],
    [403, 'forbidden'],
    [404, 'not_found'],
    [409, 'conflict'],
    [413, 'validation'],
    [429, 'rate_limited'],
    [503, 'server'],
  ] as const)('un StorageApiError con estado %i es «%s»', (status, expected) => {
    const error = new StorageApiError('x', status, String(status));
    expect(codeOf(error)).toBe(expected);
    expect(mapSupabaseError(error).cause?.source).toBe('storage');
  });

  it('Storage trae a veces solo `statusCode`, como texto', () => {
    expect(codeOf({ name: 'StorageApiError', statusCode: '404' })).toBe('not_found');
  });

  it('una petición de Storage sin respuesta es network', () => {
    expect(codeOf({ name: 'StorageUnknownError', message: 'fetch failed' })).toBe('network');
  });

  it.each([
    [401, 'auth'],
    [403, 'forbidden'],
    [404, 'not_found'],
    [422, 'validation'],
    [429, 'rate_limited'],
    [500, 'server'],
  ] as const)('un FunctionsHttpError con estado %i es «%s»', (status, expected) => {
    const error = new FunctionsHttpError({ status });
    expect(codeOf(error)).toBe(expected);
    expect(mapSupabaseError(error).cause?.source).toBe('functions');
  });

  it('un fallo del relé es server y uno de red es network', () => {
    expect(codeOf(new FunctionsRelayError({}))).toBe('server');
    expect(codeOf(new FunctionsFetchError({}))).toBe('network');
  });
});

describe('mapSupabaseError · lo demás', () => {
  it('un `fetch` que falla sin respuesta es network', () => {
    expect(codeOf(new TypeError('Network request failed'))).toBe('network');
    expect(codeOf(new TypeError('Failed to fetch'))).toBe('network');
    expect(codeOf(new TypeError('fetch failed'))).toBe('network');
    expect(mapSupabaseError(new TypeError('Network request failed')).cause?.source).toBe('network');
  });

  it.each([
    [0, 'network'],
    [408, 'network'],
    [502, 'server'],
  ] as const)('el estado HTTP %i suelto es «%s»', (status, expected) => {
    expect(codeOf({ status })).toBe(expected);
  });

  it('lo que no se reconoce es unknown', () => {
    expect(codeOf(new Error('boom'))).toBe('unknown');
    expect(codeOf({})).toBe('unknown');
    expect(codeOf(undefined)).toBe('unknown');
    expect(codeOf(null)).toBe('unknown');
    expect(codeOf('network')).toBe('unknown');
    expect(codeOf(42)).toBe('unknown');
  });

  it('un AppError se devuelve tal cual', () => {
    const error = new AppError('conflict', { source: 'postgrest' });
    expect(mapSupabaseError(error)).toBe(error);
  });

  it('siempre devuelve un AppError, con el tipo y la posibilidad de reintento de su código', () => {
    const error = mapSupabaseError({ code: 'PGRST000' });
    expect(error).toBeInstanceOf(AppError);
    expect(error.kind).toBe('server');
    expect(error.retryable).toBe(true);
    expect(error.userMessageKey).toBe('errors:server');
  });
});

describe('mapSupabaseError · lo que NUNCA conserva del servidor', () => {
  const SECRET = 'Marta Pérez Gómez';
  // El mensaje de una restricción de PostgreSQL repite la fila entera: aquí, el nombre de la persona.
  const leaky = {
    name: 'PostgrestError',
    code: '23514',
    message: `new row for relation "profiles" violates check constraint (${SECRET})`,
    details: `Failing row contains (${SECRET}, 83.5 kg).`,
    hint: SECRET,
  };

  it('ni el mensaje, ni `details`, ni `hint` llegan al AppError ni a su causa', () => {
    const error = mapSupabaseError(leaky);
    expect(error.message).toBe('validation');
    expect(JSON.stringify({ ...error, message: error.message })).not.toContain(SECRET);
    expect(JSON.stringify(error.cause)).not.toContain(SECRET);
    expect(error.stack ?? '').not.toContain(SECRET);
  });

  it('de un error ajeno solo se guardan la clase, el código y el estado', () => {
    expect(mapSupabaseError(leaky).cause).toEqual({
      source: 'postgrest',
      name: 'PostgrestError',
      code: '23514',
      status: undefined,
    });
  });

  it('un nombre o un código que no parecen un identificador no se guardan', () => {
    const cause = mapSupabaseError({ name: SECRET, code: `${SECRET}!`, status: 500 }).cause;
    expect(cause?.name).toBeUndefined();
    expect(cause?.code).toBeUndefined();
    expect(cause?.status).toBe(500);
  });
});

describe('mapResultError', () => {
  it.each(['invitation_invalid', 'invitation_expired', 'already_linked', 'forbidden'] as const)(
    'reconoce «%s»',
    (code) => {
      expect(mapResultError(code).code).toBe(code);
    },
  );

  it('cualquier otro valor es unknown', () => {
    expect(mapResultError('algo_nuevo').code).toBe('unknown');
    expect(mapResultError(undefined).code).toBe('unknown');
    expect(mapResultError(42).code).toBe('unknown');
    expect(mapResultError('constructor').code).toBe('unknown');
  });
});

describe('toAppError', () => {
  it('un código del catálogo es su AppError', () => {
    const error = toAppError('rate_limited');
    expect(error).toBeInstanceOf(AppError);
    expect(error.code).toBe('rate_limited');
    expect(error.kind).toBe('rate_limited');
  });

  it('un AppError pasa tal cual y lo que lanza Supabase se traduce', () => {
    const original = new AppError('conflict');
    expect(toAppError(original)).toBe(original);
    expect(toAppError({ code: 'PGRST301' }).code).toBe('auth');
    expect(toAppError(new TypeError('Network request failed')).code).toBe('network');
  });

  it('un texto que no es un código es unknown (no se enseña ni se interpreta)', () => {
    expect(toAppError('Marta Pérez no encontrada').code).toBe('unknown');
    expect(toAppError('constructor').code).toBe('unknown');
  });
});
