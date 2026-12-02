import type { ConfigContext } from 'expo/config';

import createConfig, {
  BASE_APPLICATION_ID,
  BASE_APPLICATION_ID_CONFIRMED,
  resolveVariant,
} from '../app.config';

const context = {
  config: { name: 'evocoach', slug: 'evocoach', android: { allowBackup: false } },
} as ConfigContext;

const originalVariant = process.env.APP_VARIANT;

afterEach(() => {
  if (originalVariant === undefined) {
    delete process.env.APP_VARIANT;
  } else {
    process.env.APP_VARIANT = originalVariant;
  }
});

describe('resolveVariant', () => {
  it('usa development cuando no hay APP_VARIANT', () => {
    expect(resolveVariant(undefined)).toBe('development');
    expect(resolveVariant('')).toBe('development');
  });

  it('acepta las variantes conocidas', () => {
    expect(resolveVariant('staging')).toBe('staging');
    expect(resolveVariant('production')).toBe('production');
  });

  it('rechaza una variante desconocida', () => {
    expect(() => resolveVariant('prod')).toThrow(/no es válido/);
  });
});

describe('app.config', () => {
  it('construye la variante development con su propio applicationId y esquema', () => {
    process.env.APP_VARIANT = 'development';
    const config = createConfig(context);

    expect(config.name).toBe('evocoach (Dev)');
    expect(config.scheme).toBe('evocoach-development');
    expect(config.android?.package).toBe(`${BASE_APPLICATION_ID}.dev`);
    expect(config.extra?.appVariant).toBe('development');
  });

  it('construye la variante staging', () => {
    process.env.APP_VARIANT = 'staging';
    const config = createConfig(context);

    expect(config.name).toBe('evocoach (Staging)');
    expect(config.android?.package).toBe(`${BASE_APPLICATION_ID}.staging`);
  });

  it('conserva la configuración estática de app.json', () => {
    process.env.APP_VARIANT = 'development';

    expect(createConfig(context).android?.allowBackup).toBe(false);
  });

  describe('plugin de Sentry (T2.10)', () => {
    const originalOrg = process.env.SENTRY_ORG;
    const originalProject = process.env.SENTRY_PROJECT;

    afterEach(() => {
      for (const [name, value] of [
        ['SENTRY_ORG', originalOrg],
        ['SENTRY_PROJECT', originalProject],
      ] as const) {
        if (value === undefined) {
          delete process.env[name];
        } else {
          process.env[name] = value;
        }
      }
    });

    function sentryOptions(variant: string): Record<string, unknown> {
      process.env.APP_VARIANT = variant;
      const plugin = createConfig(context).plugins?.find(
        (entry) => Array.isArray(entry) && entry[0] === '@sentry/react-native/expo',
      );
      return (Array.isArray(plugin) ? plugin[1] : undefined) as Record<string, unknown>;
    }

    it('apunta a la región UE: sin `url` usaría la de EE. UU.', () => {
      expect(sentryOptions('staging').url).toBe('https://de.sentry.io/');
    });

    it('toma la organización y el proyecto de las variables, y nunca lleva el token', () => {
      process.env.SENTRY_ORG = 'evocoach';
      process.env.SENTRY_PROJECT = 'app';
      const options = sentryOptions('staging');

      expect(options).toMatchObject({ organization: 'evocoach', project: 'app' });
      expect(options).not.toHaveProperty('authToken');
    });

    it('sin las variables pasa cadenas vacías (el plugin no avisa y el SDK las lee del entorno)', () => {
      delete process.env.SENTRY_ORG;
      delete process.env.SENTRY_PROJECT;

      expect(sentryOptions('staging')).toMatchObject({ organization: '', project: '' });
    });

    it.each([
      ['development', true],
      ['staging', false],
    ])('en %s la subida de sourcemaps se desactiva: %s', (variant, disabled) => {
      expect(sentryOptions(variant).disableAutoUpload).toBe(disabled);
    });

    it('conserva los plugins de app.json', () => {
      process.env.APP_VARIANT = 'development';
      const plugins = createConfig({
        config: { ...context.config, plugins: ['expo-router'] },
      } as ConfigContext).plugins;

      expect(plugins?.[0]).toBe('expo-router');
    });
  });

  it('bloquea la variante production hasta confirmar el applicationId', () => {
    process.env.APP_VARIANT = 'production';

    if (BASE_APPLICATION_ID_CONFIRMED) {
      expect(createConfig(context).android?.package).toBe(BASE_APPLICATION_ID);
    } else {
      expect(() => createConfig(context)).toThrow(/bloqueada/);
    }
  });
});
