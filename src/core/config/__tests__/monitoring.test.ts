import { parseEnv } from '../env';
import { isEuSentryDsn, readAppVariant, readSentryDsn } from '../monitoring';

// `Constants.expoConfig` es un getter del módulo: se sustituye por uno que lee esta variable al llamarlo.
let mockExpoConfig: unknown = null;
jest.mock('expo-constants', () => ({
  __esModule: true,
  default: {
    get expoConfig() {
      return mockExpoConfig;
    },
  },
}));

const EU_DSN = 'https://0123456789abcdef@o4500.ingest.de.sentry.io/4501';
const SUPABASE = {
  EXPO_PUBLIC_SUPABASE_URL: 'https://abc.supabase.co',
  EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_AbCdEfGhIjKlMnOpQrStUv',
};

describe('isEuSentryDsn', () => {
  it.each([EU_DSN, 'https://abc@o1.ingest.de.sentry.io/1', 'https://abc@de.sentry.io/12'])(
    'acepta %s',
    (dsn) => {
      expect(isEuSentryDsn(dsn)).toBe(true);
    },
  );

  it.each([
    ['la región de EE. UU. sin sufijo', 'https://abc@o1.ingest.sentry.io/1'],
    ['la región de EE. UU. explícita', 'https://abc@o1.ingest.us.sentry.io/1'],
    ['http', 'http://abc@o1.ingest.de.sentry.io/1'],
    ['un DSN antiguo con secreto', 'https://abc:secreto@o1.ingest.de.sentry.io/1'],
    ['un host que solo lo contiene', 'https://abc@o1.ingest.de.sentry.io.evil.com/1'],
    ['un host que lo lleva en la ruta', 'https://abc@evil.com/de.sentry.io/1'],
    ['sin proyecto', 'https://abc@o1.ingest.de.sentry.io/'],
    ['un proyecto que no es un número', 'https://abc@o1.ingest.de.sentry.io/x'],
    ['sin clave', 'https://o1.ingest.de.sentry.io/1'],
    ['vacío', ''],
    ['texto cualquiera', 'no-es-un-dsn'],
  ])('rechaza %s', (_label, dsn) => {
    expect(isEuSentryDsn(dsn)).toBe(false);
  });
});

describe('readSentryDsn', () => {
  const original = process.env.EXPO_PUBLIC_SENTRY_DSN;

  afterEach(() => {
    if (original === undefined) {
      delete process.env.EXPO_PUBLIC_SENTRY_DSN;
    } else {
      process.env.EXPO_PUBLIC_SENTRY_DSN = original;
    }
  });

  it('devuelve el DSN de la UE', () => {
    process.env.EXPO_PUBLIC_SENTRY_DSN = EU_DSN;

    expect(readSentryDsn()).toBe(EU_DSN);
  });

  it.each([undefined, '', 'https://abc@o1.ingest.sentry.io/1', 'basura'])(
    'con %p devuelve undefined y no lanza',
    (value) => {
      if (value === undefined) {
        delete process.env.EXPO_PUBLIC_SENTRY_DSN;
      } else {
        process.env.EXPO_PUBLIC_SENTRY_DSN = value;
      }

      expect(readSentryDsn()).toBeUndefined();
    },
  );
});

describe('readAppVariant', () => {
  afterEach(() => {
    mockExpoConfig = null;
  });

  it.each(['development', 'staging', 'production'])(
    'lee la variante %s de extra.appVariant',
    (value) => {
      mockExpoConfig = { extra: { appVariant: value } };

      expect(readAppVariant()).toBe(value);
    },
  );

  it.each([{ extra: {} }, { extra: { appVariant: 'prod' } }, { extra: { appVariant: 3 } }, null])(
    'con %p usa development',
    (value) => {
      mockExpoConfig = value;

      expect(readAppVariant()).toBe('development');
    },
  );
});

describe('EXPO_PUBLIC_SENTRY_DSN en el esquema del entorno', () => {
  it('es opcional: sin ella el entorno vale', () => {
    expect(() => parseEnv(SUPABASE)).not.toThrow();
  });

  it('una línea vacía (un .env sin rellenar) cuenta como ausente', () => {
    expect(
      parseEnv({ ...SUPABASE, EXPO_PUBLIC_SENTRY_DSN: '' }).EXPO_PUBLIC_SENTRY_DSN,
    ).toBeUndefined();
  });

  it('acepta un DSN de la UE', () => {
    expect(parseEnv({ ...SUPABASE, EXPO_PUBLIC_SENTRY_DSN: EU_DSN }).EXPO_PUBLIC_SENTRY_DSN).toBe(
      EU_DSN,
    );
  });

  it('rechaza un DSN de EE. UU. nombrando la variable y sin repetir su valor', () => {
    const us = 'https://claveSecretaDeprueba@o1.ingest.sentry.io/1';

    let message = '';
    try {
      parseEnv({ ...SUPABASE, EXPO_PUBLIC_SENTRY_DSN: us });
    } catch (error) {
      message = error instanceof Error ? error.message : '';
    }

    expect(message).toContain('EXPO_PUBLIC_SENTRY_DSN');
    expect(message).toContain('región UE');
    expect(message).not.toContain('claveSecretaDeprueba');
  });
});
