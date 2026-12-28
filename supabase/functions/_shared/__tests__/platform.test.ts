import { platformPublishableKey, platformSecretKey, sameSecret } from '../platform';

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

  // Lo que queda tras cambiar una clave filtrada: la nueva se llama de otra forma y la `default` se ha borrado.
  it.each([
    '{"nueva":"sí"}',
    '{"nueva":"sí","vacía":""}',
    '{"default":"","nueva":"sí"}',
    '{"default":null,"nueva":"sí"}',
  ])('sin «default», con %s usa la única que hay, aunque haya una suelta', (raw) => {
    expect(
      from({
        SUPABASE_SECRET_KEYS: raw,
        SUPABASE_SECRET_KEY: 'no',
        SUPABASE_SERVICE_ROLE_KEY: 'no',
      }),
    ).toBe('sí');
  });

  it('con varias y ninguna «default» no adivina: la suelta, la de siempre o ninguna', () => {
    const several = { SUPABASE_SECRET_KEYS: '{"una":"no","otra":"tampoco"}' };
    expect(from({ ...several, SUPABASE_SECRET_KEY: 'suelta' })).toBe('suelta');
    expect(from({ ...several, SUPABASE_SERVICE_ROLE_KEY: 'antigua' })).toBe('antigua');
    expect(from(several)).toBeUndefined();
  });

  it.each([
    'esto no es JSON',
    'null',
    '{}',
    '{"default":""}',
    '{"default":7}',
    '{"otra":7}',
    '"texto"',
    '["texto"]',
  ])('con %s usa la suelta', (raw) => {
    expect(from({ SUPABASE_SECRET_KEYS: raw, SUPABASE_SECRET_KEY: 'suelta' })).toBe('suelta');
  });

  it('sin ninguna de las dos, la de siempre; y sin nada, nada', () => {
    expect(from({ SUPABASE_SERVICE_ROLE_KEY: 'antigua' })).toBe('antigua');
    expect(from({})).toBeUndefined();
  });
});

describe('platformPublishableKey', () => {
  const from = (values: Record<string, string>) => platformPublishableKey((name) => values[name]);

  it('mira sus propias variables, en el mismo orden, y nunca una secreta', () => {
    const secrets = {
      SUPABASE_SECRET_KEYS: '{"default":"secreta"}',
      SUPABASE_SECRET_KEY: 'secreta',
    };
    const all = {
      ...secrets,
      SUPABASE_PUBLISHABLE_KEYS: '{"default":"por nombre"}',
      SUPABASE_PUBLISHABLE_KEY: 'suelta',
      SUPABASE_ANON_KEY: 'antigua',
    };
    expect(from(all)).toBe('por nombre');
    expect(from({ ...all, SUPABASE_PUBLISHABLE_KEYS: '{"nueva":"única"}' })).toBe('única');
    expect(from({ ...all, SUPABASE_PUBLISHABLE_KEYS: '{}' })).toBe('suelta');
    expect(from({ ...secrets, SUPABASE_ANON_KEY: 'antigua' })).toBe('antigua');
    expect(from(secrets)).toBeUndefined();
  });
});
