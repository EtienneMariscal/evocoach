import { classifySupabaseKey, getEnv, parseEnv, resetEnvCache } from '../env';

const URL_KEY = 'EXPO_PUBLIC_SUPABASE_URL';
const KEY_KEY = 'EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY';

const PUBLISHABLE = 'sb_publishable_AbCdEfGhIjKlMnOpQrStUv';
const SECRET = 'sb_secret_ZyXwVuTsRqPoNmLkJiHgFe';

function fakeJwt(payload: Record<string, unknown>): string {
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode(payload)}.firma`;
}

describe('classifySupabaseKey', () => {
  it('acepta la clave pública nueva', () => {
    expect(classifySupabaseKey(PUBLISHABLE)).toBe('ok');
  });

  it('acepta la clave antigua con rol anon', () => {
    expect(classifySupabaseKey(fakeJwt({ role: 'anon' }))).toBe('ok');
  });

  it('lee el payload aunque use los caracteres propios de base64url (- y _)', () => {
    // «~~~???» da `fn5-Pz8_` en base64url y `fn5+Pz8/` en base64 normal.
    const withSpecialChars = (role: string) => fakeJwt({ role, relleno: '~~~???' });
    expect(withSpecialChars('anon').split('.')[1]).toMatch(/[-_]/u);
    expect(classifySupabaseKey(withSpecialChars('anon'))).toBe('ok');
    expect(classifySupabaseKey(withSpecialChars('service_role'))).toBe('secret');
  });

  it('marca como secretas la clave nueva secreta y el JWT service_role', () => {
    expect(classifySupabaseKey(SECRET)).toBe('secret');
    expect(classifySupabaseKey(fakeJwt({ role: 'service_role' }))).toBe('secret');
  });

  it('no reconoce cualquier otra cosa', () => {
    expect(classifySupabaseKey('')).toBe('unknown');
    expect(classifySupabaseKey('una-clave-cualquiera')).toBe('unknown');
    expect(classifySupabaseKey('a.b.c')).toBe('unknown');
    expect(classifySupabaseKey(fakeJwt({ role: 'authenticated' }))).toBe('unknown');
    expect(classifySupabaseKey(fakeJwt({ sub: 'sin-rol' }))).toBe('unknown');
  });
});

describe('parseEnv', () => {
  it('acepta https y la clave pública', () => {
    expect(parseEnv({ [URL_KEY]: 'https://abc.supabase.co', [KEY_KEY]: PUBLISHABLE })).toEqual({
      [URL_KEY]: 'https://abc.supabase.co',
      [KEY_KEY]: PUBLISHABLE,
    });
  });

  it.each([
    'http://localhost:54321',
    'http://127.0.0.1:54321',
    'http://10.0.2.2:54321',
    'http://192.168.1.20:54321',
    'http://10.1.2.3:54321',
    'https://localhost:54321',
  ])('acepta %s en desarrollo', (url) => {
    expect(() => parseEnv({ [URL_KEY]: url, [KEY_KEY]: PUBLISHABLE })).not.toThrow();
  });

  it.each([
    'http://abc.supabase.co',
    'http://localhost.evil.com',
    'http://notlocalhost',
    'http://evil-10.0.2.2',
    'http://evil.com/localhost',
    'http://172.16.0.1:54321',
    'ftp://abc.supabase.co',
    'abc.supabase.co',
    'no es una url',
  ])('rechaza %s', (url) => {
    expect(() => parseEnv({ [URL_KEY]: url, [KEY_KEY]: PUBLISHABLE })).toThrow(URL_KEY);
  });

  it('dice qué variables faltan, por su nombre', () => {
    expect(() => parseEnv({})).toThrow(
      new RegExp(`${URL_KEY}: falta[\\s\\S]*${KEY_KEY}: falta`, 'u'),
    );
    expect(() => parseEnv({ [URL_KEY]: '', [KEY_KEY]: '' })).toThrow(/falta/u);
  });

  it('rechaza una clave secreta con un aviso propio', () => {
    expect(() => parseEnv({ [URL_KEY]: 'https://abc.supabase.co', [KEY_KEY]: SECRET })).toThrow(
      /SECRETA/u,
    );
    expect(() =>
      parseEnv({
        [URL_KEY]: 'https://abc.supabase.co',
        [KEY_KEY]: fakeJwt({ role: 'service_role' }),
      }),
    ).toThrow(/SECRETA/u);
  });

  it('rechaza una clave que no es de Supabase', () => {
    expect(() =>
      parseEnv({ [URL_KEY]: 'https://abc.supabase.co', [KEY_KEY]: 'cualquier-cosa' }),
    ).toThrow(/no es una clave pública/u);
  });

  it('no repite nunca el valor de una variable en el error', () => {
    const secretJwt = fakeJwt({ role: 'service_role', marca: 'VALOR-QUE-NO-DEBE-SALIR' });
    const attempts: Record<string, string>[] = [
      { [URL_KEY]: 'http://VALOR-QUE-NO-DEBE-SALIR.com', [KEY_KEY]: PUBLISHABLE },
      { [URL_KEY]: 'https://abc.supabase.co', [KEY_KEY]: secretJwt },
      { [URL_KEY]: 'https://abc.supabase.co', [KEY_KEY]: SECRET },
      { [URL_KEY]: 'https://abc.supabase.co', [KEY_KEY]: 'VALOR-QUE-NO-DEBE-SALIR' },
    ];
    for (const raw of attempts) {
      let message = '';
      try {
        parseEnv(raw);
      } catch (error) {
        message = error instanceof Error ? error.message : '';
      }
      expect(message).not.toBe('');
      expect(message).not.toContain('VALOR-QUE-NO-DEBE-SALIR');
      expect(message).not.toContain(SECRET);
      expect(message).not.toContain(secretJwt);
    }
  });
});

describe('getEnv', () => {
  const original = { url: process.env[URL_KEY], key: process.env[KEY_KEY] };

  afterEach(() => {
    resetEnvCache();
    for (const [name, value] of [
      [URL_KEY, original.url],
      [KEY_KEY, original.key],
    ] as const) {
      if (value === undefined) {
        delete process.env[name];
      } else {
        process.env[name] = value;
      }
    }
  });

  it('lee process.env y lo guarda', () => {
    process.env[URL_KEY] = 'https://abc.supabase.co';
    process.env[KEY_KEY] = PUBLISHABLE;
    const first = getEnv();
    expect(first[URL_KEY]).toBe('https://abc.supabase.co');
    process.env[URL_KEY] = 'https://otra.supabase.co';
    expect(getEnv()).toBe(first);
    resetEnvCache();
    expect(getEnv()[URL_KEY]).toBe('https://otra.supabase.co');
  });

  it('falla si falta la configuración', () => {
    delete process.env[URL_KEY];
    delete process.env[KEY_KEY];
    expect(() => getEnv()).toThrow(/Configuración de entorno no válida/u);
  });
});
