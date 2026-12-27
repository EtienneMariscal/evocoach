import { bearerToken, mapAuthorizeFailure } from '../session';

// Una sesión inventada, sin forma de JWT y de poca entropía a propósito: el escáner de secretos del CI marca las dos cosas.
const TOKEN = 'prueba-prueba-prueba';

describe('bearerToken', () => {
  it.each([
    [`Bearer ${TOKEN}`, TOKEN],
    [`bearer ${TOKEN}`, TOKEN],
    [`  Bearer ${TOKEN}  `, TOKEN],
    ['Bearer a', 'a'],
  ])('«%s» → token', (header, token) => {
    expect(bearerToken(header)).toBe(token);
  });

  it.each([
    null,
    '',
    'Bearer',
    'Bearer ',
    'Basic abc',
    'Bearer a b',
    'Token abc',
    'Token Bearer abc',
    TOKEN,
  ])('«%s» → nada', (header) => {
    expect(bearerToken(header)).toBeNull();
  });
});

describe('mapAuthorizeFailure', () => {
  it.each([
    ['forbidden de la base de datos', { code: '42501', message: 'forbidden' }, 403, 'forbidden'],
    ['forbidden sin el HTTP', { code: '42501', message: 'forbidden' }, null, 'forbidden'],
    ['límite', { code: 'P0001', message: 'rate_limited' }, 400, 'rate_limited'],
    [
      'sin permiso de ejecución (clave anónima como sesión)',
      { code: '42501', message: 'permission denied for function request_photo_access' },
      403,
      'auth',
    ],
    ['sesión mal firmada', { code: 'PGRST301', message: 'JWSError' }, 401, 'auth'],
    ['sesión caducada', { code: 'PGRST303', message: 'JWT expired' }, 401, 'auth'],
    ['sesión mal firmada sin el HTTP', { code: 'PGRST301', message: 'JWSError' }, null, 'auth'],
    ['sesión caducada sin el HTTP', { code: 'PGRST303', message: 'JWT expired' }, 400, 'auth'],
    ['un 401 sin código', { message: 'Unauthorized' }, 401, 'auth'],
    ['un fallo interno', { code: 'XX000', message: 'internal error' }, 500, 'server'],
    ['otra excepción de la RPC', { code: 'P0001', message: 'conflict' }, 400, 'server'],
    ['un forbidden con otro código', { code: '23505', message: 'forbidden' }, 409, 'server'],
    ['un rate_limited con otro código', { code: '42501', message: 'rate_limited' }, 403, 'auth'],
    ['un error sin forma', 'boom', null, 'server'],
    ['nada', undefined, null, 'server'],
    ['nulo', null, null, 'server'],
  ])('%s', (_caso, failure, status, expected) => {
    expect(mapAuthorizeFailure(failure, status)).toBe(expected);
  });
});
