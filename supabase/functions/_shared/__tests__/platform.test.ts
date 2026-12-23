import { platformSecretKey, sameSecret } from '../platform';

describe('sameSecret', () => {
  it.each([
    ['prueba', 'prueba', true],
    ['prueba', 'pruebA', false],
    ['prueba', 'prueb', false],
    ['prueb', 'prueba', false],
    ['', 'prueba', false],
    ['xprueba', 'prueba', false],
    ['contraseña', 'contraseña', true],
  ])('«%s» frente a «%s»: %s', (given, expected, same) => {
    expect(sameSecret(given, expected)).toBe(same);
  });
});

describe('platformSecretKey', () => {
  const from = (values: Record<string, string>) => platformSecretKey((name) => values[name]);

  it('usa la «default» de las que llegan por nombre, aunque haya una suelta', () => {
    expect(
      from({ SUPABASE_SECRET_KEYS: '{"otra":"no","default":"sí"}', SUPABASE_SECRET_KEY: 'no' }),
    ).toBe('sí');
  });

  it.each([
    'esto no es JSON',
    'null',
    '{"otra":"no"}',
    '{"default":""}',
    '{"default":7}',
    '"texto"',
  ])('con %s usa la suelta', (raw) => {
    expect(from({ SUPABASE_SECRET_KEYS: raw, SUPABASE_SECRET_KEY: 'suelta' })).toBe('suelta');
  });

  it('sin ninguna de las dos, la de siempre; y sin nada, nada', () => {
    expect(from({ SUPABASE_SERVICE_ROLE_KEY: 'antigua' })).toBe('antigua');
    expect(from({})).toBeUndefined();
  });
});
