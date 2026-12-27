import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import type { ConfigContext } from 'expo/config';
import type { ExportedConfig } from 'expo/config-plugins';

import createConfig, {
  BASE_APPLICATION_ID,
  DEV_ONLY_PERMISSION,
  GOOGLE_SERVICES_FILE,
  LOCAL_HTTP_PLUGIN,
  NATIVE_PACKAGE,
  readLocalPlugins,
  resolveE2eBuild,
  resolveGoogleServicesFile,
  resolveInviteLinkHost,
  resolveRuntimeVersion,
  resolveVariant,
} from '../app.config';
import withLocalHttp from '../plugins/with-local-http.cjs';
import { isInviteLinkHost } from '../src/core/config/invite-link-host';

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

  it.each([
    ['development', ['uno']],
    ['staging', ['uno', DEV_ONLY_PERMISSION]],
    ['production', ['uno', DEV_ONLY_PERMISSION]],
  ])(
    '%s bloquea los permisos %j: el de desarrollo solo queda en desarrollo (T10.5)',
    (variant, blocked) => {
      process.env.APP_VARIANT = variant;
      const config = createConfig({
        config: { ...context.config, android: { blockedPermissions: ['uno'] } },
      } as ConfigContext);

      expect(config.android?.blockedPermissions).toEqual(blocked);
    },
  );

  it('sin permisos bloqueados en app.json tampoco falla', () => {
    process.env.APP_VARIANT = 'development';

    expect(createConfig(context).android?.blockedPermissions).toEqual([]);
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

  describe('enlaces de invitación (T3.2)', () => {
    const originalHost = process.env.INVITE_LINK_HOST;

    beforeEach(() => {
      process.env.APP_VARIANT = 'staging';
    });

    afterEach(() => {
      if (originalHost === undefined) {
        delete process.env.INVITE_LINK_HOST;
      } else {
        process.env.INVITE_LINK_HOST = originalHost;
      }
    });

    it.each([undefined, ''])(
      'sin INVITE_LINK_HOST (%p) no abre App Links ni deja dominio en extra',
      (value) => {
        if (value === undefined) {
          delete process.env.INVITE_LINK_HOST;
        } else {
          process.env.INVITE_LINK_HOST = value;
        }
        const config = createConfig(context);

        expect(config.android).not.toHaveProperty('intentFilters');
        expect(config.extra).not.toHaveProperty('inviteLinkHost');
      },
    );

    it('con INVITE_LINK_HOST abre un App Link verificado solo para /invite/ de ese dominio', () => {
      process.env.INVITE_LINK_HOST = 'invitar.evocoach.es';
      const config = createConfig(context);

      expect(config.android?.intentFilters).toEqual([
        {
          action: 'VIEW',
          autoVerify: true,
          data: [{ scheme: 'https', host: 'invitar.evocoach.es', pathPrefix: '/invite/' }],
          category: ['BROWSABLE', 'DEFAULT'],
        },
      ]);
      expect(config.extra?.inviteLinkHost).toBe('invitar.evocoach.es');
    });

    it('conserva los intentFilters de app.json y no toca el resto de android', () => {
      process.env.INVITE_LINK_HOST = 'evocoach.es';
      const existing = { action: 'VIEW', data: [{ scheme: 'otro' }], category: ['DEFAULT'] };
      const config = createConfig({
        config: { ...context.config, android: { allowBackup: false, intentFilters: [existing] } },
      } as ConfigContext);

      expect(config.android?.intentFilters).toHaveLength(2);
      expect(config.android?.intentFilters?.[0]).toEqual(existing);
      expect(config.android?.allowBackup).toBe(false);
      expect(config.android?.package).toBe(`${BASE_APPLICATION_ID}.staging`);
    });

    // `app.config.ts` lleva copia de la expresión de la app (el cargador de Expo no importa ficheros `.ts`): no pueden divergir.
    it.each([
      'evocoach.es',
      'invitar.evocoach.es',
      'a-b.example.com',
      `${'a'.repeat(63)}.es`,
      `${'a'.repeat(64)}.es`,
      'https://evocoach.es',
      'evocoach.es/invite',
      'evocoach.es:8443',
      '*.evocoach.es',
      'Evocoach.es',
      'localhost',
      '192.168.0.1',
      '-evocoach.es',
      'evocoach-.es',
      'evocoach..es',
      'evocoach.es.',
      ' evocoach.es',
    ])('la copia de la expresión de la app opina igual de «%s»', (host) => {
      const accepted = (() => {
        try {
          return resolveInviteLinkHost(host) === host;
        } catch {
          return false;
        }
      })();

      expect(accepted).toBe(isInviteLinkHost(host));
    });

    it.each(['https://evocoach.es', 'evocoach.es/invite', 'Evocoach.es', '*.evocoach.es'])(
      'rechaza INVITE_LINK_HOST "%s" en vez de ignorarlo',
      (value) => {
        process.env.INVITE_LINK_HOST = value;

        expect(() => createConfig(context)).toThrow(/INVITE_LINK_HOST/);
      },
    );
  });

  it('construye la variante production con el applicationId definitivo (ADR 0001)', () => {
    process.env.APP_VARIANT = 'production';
    const config = createConfig(context);

    expect(config.name).toBe('evocoach');
    expect(config.scheme).toBe('evocoach');
    // Literal a propósito: es el id de la app en Play Console y es permanente; cambiarlo sería publicar otra app.
    expect(config.android?.package).toBe('es.evocoach');
    expect(config.extra?.appVariant).toBe('production');
  });
});

describe('actualizaciones sin build (ADR 0088)', () => {
  const root = path.join(__dirname, '..');
  const readJson = (file: string): unknown =>
    JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));
  const { packages } = readJson('package-lock.json') as {
    packages: Record<string, { version?: string }>;
  };
  const app = { version: '1.2.3', plugins: ['expo-router'], android: { allowBackup: false } };
  const lock = {
    'node_modules/expo-image': { version: '58.0.1' },
    'node_modules/react-native': { version: '0.88.2' },
    'node_modules/zod': { version: '4.0.0' },
  };
  const base = resolveRuntimeVersion(app, lock);

  it('la versión nativa lleva la de la app delante y no depende del orden de los paquetes', () => {
    expect(base).toMatch(/^1\.2\.3-[0-9a-f]{12}$/);
    const reversed = Object.fromEntries(Object.entries(lock).reverse());
    expect(resolveRuntimeVersion(app, reversed)).toBe(base);
  });

  it.each([
    [
      'otra versión de un paquete nativo',
      app,
      { ...lock, 'node_modules/expo-image': { version: '58.0.2' } },
    ],
    [
      'un paquete nativo nuevo',
      app,
      { ...lock, 'node_modules/react-native-svg': { version: '15.0.0' } },
    ],
    [
      'una copia anidada',
      app,
      { ...lock, 'node_modules/expo/node_modules/expo-font': { version: '1.0.0' } },
    ],
    ['otro plugin', { ...app, plugins: ['expo-router', 'expo-sqlite'] }, lock],
    ['otra configuración de Android', { ...app, android: { allowBackup: true } }, lock],
    ['otra versión de la app', { ...app, version: '1.2.4' }, lock],
  ])(
    'cambia con %s: esa actualización no llega a una build que no la soporta',
    (_, nextApp, nextLock) => {
      expect(resolveRuntimeVersion(nextApp, nextLock)).not.toBe(base);
    },
  );

  it('no cambia con un paquete que es solo JavaScript: esa actualización sí llega', () => {
    const next = { ...lock, 'node_modules/zod': { version: '4.1.0' } };
    expect(resolveRuntimeVersion(app, next)).toBe(base);
  });

  it('cambia si cambia el contenido de un plugin propio, aunque su ruta sea la misma', () => {
    expect(resolveRuntimeVersion(app, lock, ['a'])).not.toBe(
      resolveRuntimeVersion(app, lock, ['b']),
    );
  });

  it('lee los plugins propios, con o sin opciones, y le dan igual los finales de línea', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plugins-'));
    fs.writeFileSync(path.join(dir, 'a.cjs'), 'uno\r\ndos\r\n');
    fs.writeFileSync(path.join(dir, 'b.cjs'), 'uno\ndos\n');

    expect(readLocalPlugins(['expo-router', './a.cjs', ['./b.cjs', { x: 1 }], []], dir)).toEqual([
      'uno\ndos\n',
      'uno\ndos\n',
    ]);
    expect(readLocalPlugins(undefined, dir)).toEqual([]);
    fs.rmSync(dir, { recursive: true });
  });

  it('la versión de la app cuenta los plugins propios que registra `app.json`', () => {
    const { expo } = readJson('app.json') as { expo: Parameters<typeof resolveRuntimeVersion>[0] };
    const sources = readLocalPlugins(expo.plugins);

    expect(sources).toHaveLength(1);
    expect(createConfig(context).runtimeVersion).toBe(
      resolveRuntimeVersion(expo, packages, sources),
    );
  });

  // Si falla: un paquete con código nativo no cuenta para la versión nativa. Hay que añadirlo a `NATIVE_PACKAGE`.
  it('tiene en cuenta todos los paquetes instalados con código nativo de Android', () => {
    const withNativeCode = Object.keys(packages).filter((location) =>
      ['build.gradle', 'build.gradle.kts'].some((file) =>
        fs.existsSync(path.join(root, location, 'android', file)),
      ),
    );

    expect(withNativeCode).toContain('node_modules/expo-sqlite');
    expect(withNativeCode.filter((location) => !NATIVE_PACKAGE.test(location))).toEqual([]);
    expect(NATIVE_PACKAGE.test('node_modules/react-native')).toBe(true);
  });

  // EAS hace fallar la build si el PC y el servidor no obtienen la misma versión: `google-services.json` solo está en el servidor.
  it('no depende del entorno: es la misma en el PC y en el servidor', () => {
    const names = ['APP_VARIANT', 'GOOGLE_SERVICES_JSON', 'INVITE_LINK_HOST'] as const;
    const original = names.map((name) => [name, process.env[name]] as const);
    process.env.APP_VARIANT = 'staging';
    const here = createConfig(context).runtimeVersion;
    process.env.GOOGLE_SERVICES_JSON = '/home/expo/secrets/google-services.json';
    process.env.INVITE_LINK_HOST = 'evocoach.es';
    const there = createConfig(context).runtimeVersion;
    for (const [name, value] of original) {
      if (value === undefined) {
        delete process.env[name];
      } else {
        process.env[name] = value;
      }
    }

    expect(typeof here).toBe('string');
    expect(there).toBe(here);
  });

  it('cada perfil que se instala escucha un canal, y el de desarrollo ninguno', () => {
    const { build } = readJson('eas.json') as { build: Record<string, { channel?: string }> };
    const { expo } = readJson('app.json') as {
      expo: { updates: { url: string }; extra: { eas: { projectId: string } } };
    };

    expect(build.preview?.channel).toBe('preview');
    expect(build.production?.channel).toBe('production');
    expect(build.development?.channel).toBeUndefined();
    expect(expo.updates.url).toBe(`https://u.expo.dev/${expo.extra.eas.projectId}`);
  });
});

describe('app.json · las fotos (T7.1)', () => {
  const appJson = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'app.json'), 'utf8')) as {
    expo: {
      plugins: unknown[];
      android?: { blockedPermissions?: string[]; permissions?: string[] };
    };
  };
  const pickerPlugin = appJson.expo.plugins.find(
    (entry) => Array.isArray(entry) && entry[0] === 'expo-image-picker',
  );
  const pickerOptions = (Array.isArray(pickerPlugin) ? pickerPlugin[1] : undefined) as
    Record<string, unknown> | undefined;

  it('declara el plugin del selector de fotos', () => {
    expect(pickerOptions).toBeDefined();
  });

  it('sin permiso de micrófono: el plugin lo añade a Android por defecto y la app no graba audio', () => {
    expect(pickerOptions?.microphonePermission).toBe(false);
  });

  it('explica en español para qué usa la cámara y las fotos', () => {
    expect(pickerOptions?.cameraPermission).toEqual(expect.stringMatching(/cámara/));
    expect(pickerOptions?.photosPermission).toEqual(expect.stringMatching(/fotos/));
  });

  // Sin `WRITE_EXTERNAL_STORAGE` la cámara de `expo-image-picker` falla en Android 9 o anterior (su comprobación del permiso lo exige
  // allí); en Android 10 o posterior no se llega a pedir, y la galería es el selector del sistema (no pide nada). Se deja como viene.
  it('no bloquea los permisos de almacenamiento que declara el selector de fotos', () => {
    const blocked = appJson.expo.android?.blockedPermissions ?? [];
    expect(blocked).not.toContain('android.permission.WRITE_EXTERNAL_STORAGE');
    expect(blocked).not.toContain('android.permission.CAMERA');
  });

  // `expo-screen-capture` declara los dos. El primero solo sirve para DETECTAR capturas en Android 13 y Google Play lo restringe. Sin el segundo
  // la app se cerraría al arrancar en Android 14 o posterior: el módulo registra su aviso de captura al cargarse.
  it('quita el permiso de leer fotos que añade el bloqueo de capturas, y solo ese (T9.12)', () => {
    expect(appJson.expo.android?.blockedPermissions).toEqual([
      'android.permission.READ_MEDIA_IMAGES',
    ]);
  });

  it('no declara el permiso de lectura de fotos de Android 13 (el selector del sistema no lo necesita)', () => {
    expect(appJson.expo.android?.permissions ?? []).not.toContain(
      'android.permission.READ_MEDIA_IMAGES',
    );
  });
});

describe('google-services.json para el push (T8.6)', () => {
  const NAMES = ['APP_VARIANT', 'GOOGLE_SERVICES_JSON', 'EAS_BUILD', 'EAS_BUILD_PLATFORM'] as const;
  const original = NAMES.map((name) => [name, process.env[name]] as const);

  beforeEach(() => {
    for (const name of NAMES) {
      delete process.env[name];
    }
    // La máquina de quien desarrolla puede tener un google-services.json suelto: cada prueba dice si existe.
    jest.spyOn(fs, 'existsSync').mockReturnValue(false);
  });

  afterEach(() => {
    jest.restoreAllMocks();
    for (const [name, value] of original) {
      if (value === undefined) {
        delete process.env[name];
      } else {
        process.env[name] = value;
      }
    }
  });

  it('el fichero local está en la raíz del proyecto', () => {
    expect(GOOGLE_SERVICES_FILE).toBe('./google-services.json');
  });

  it('la ruta de la variable de EAS manda aunque haya un fichero local', () => {
    expect(resolveGoogleServicesFile('/eas/file', true)).toBe('/eas/file');
    expect(resolveGoogleServicesFile('/eas/file', false)).toBe('/eas/file');
  });

  it.each([undefined, ''])('sin variable (%p) usa el fichero local solo si existe', (value) => {
    expect(resolveGoogleServicesFile(value, true)).toBe(GOOGLE_SERVICES_FILE);
    expect(resolveGoogleServicesFile(value, false)).toBeNull();
  });

  it('pone la ruta en android.googleServicesFile y conserva lo demás de android', () => {
    process.env.APP_VARIANT = 'staging';
    process.env.GOOGLE_SERVICES_JSON = '/eas/file';

    const config = createConfig(context);

    expect(config.android?.googleServicesFile).toBe('/eas/file');
    expect(config.android?.package).toBe(`${BASE_APPLICATION_ID}.staging`);
    expect(config.android?.allowBackup).toBe(false);
  });

  it('busca el fichero local por su ruta y, si está, lo usa', () => {
    jest.mocked(fs.existsSync).mockImplementation((file) => file === GOOGLE_SERVICES_FILE);

    expect(createConfig(context).android?.googleServicesFile).toBe(GOOGLE_SERVICES_FILE);
  });

  it('sin variable ni fichero (en local o en el CI) no pone nada y no falla', () => {
    expect(createConfig(context).android).not.toHaveProperty('googleServicesFile');
  });

  it('una build de Android en EAS sin el fichero falla en vez de salir sin avisos', () => {
    process.env.EAS_BUILD = 'true';
    process.env.EAS_BUILD_PLATFORM = 'android';

    expect(() => createConfig(context)).toThrow(/GOOGLE_SERVICES_JSON/);
  });

  it('con la variable, la build de Android en EAS sale', () => {
    process.env.EAS_BUILD = 'true';
    process.env.EAS_BUILD_PLATFORM = 'android';
    process.env.GOOGLE_SERVICES_JSON = '/eas/file';

    expect(createConfig(context).android?.googleServicesFile).toBe('/eas/file');
  });

  it.each([
    ['una build de iOS en EAS (iOS usa APNs)', 'true', 'ios'],
    ['fuera de EAS con la plataforma android', undefined, 'android'],
    ['en EAS sin decir plataforma', 'true', undefined],
  ])('no lo exige en %s', (_case, easBuild, platform) => {
    if (easBuild !== undefined) {
      process.env.EAS_BUILD = easBuild;
    }
    if (platform !== undefined) {
      process.env.EAS_BUILD_PLATFORM = platform;
    }

    expect(() => createConfig(context)).not.toThrow();
  });

  it('el fichero de Firebase y la clave de cuenta de servicio están fuera de git', () => {
    const ignored = fs
      .readFileSync(path.join(__dirname, '..', '.gitignore'), 'utf8')
      .split(/\r?\n/);

    expect(ignored).toContain('google-services*.json');
    expect(ignored).toContain('GoogleService-Info.plist');
    expect(ignored).toContain('*-firebase-adminsdk-*.json');
  });
});

describe('la app de las pruebas E2E (T10.4, ADR 0098)', () => {
  const withUpdates = {
    config: { ...context.config, plugins: ['uno'], updates: { url: 'https://u.expo.dev/x' } },
  } as ConfigContext;

  afterEach(() => {
    delete process.env.E2E_BUILD;
    delete process.env.EAS_BUILD;
  });

  it.each([undefined, ''])(
    'sin E2E_BUILD (%j) no cambia nada: ni `http` ni actualizaciones',
    (raw) => {
      if (raw !== undefined) {
        process.env.E2E_BUILD = raw;
      }
      const config = createConfig(withUpdates);

      expect(config.plugins).not.toContain(LOCAL_HTTP_PLUGIN);
      expect(config.updates).toEqual({ url: 'https://u.expo.dev/x' });
    },
  );

  it('con E2E_BUILD permite `http` y apaga las actualizaciones, sin tocar lo demás', () => {
    const normal = createConfig(withUpdates);
    process.env.E2E_BUILD = '1';
    const config = createConfig(withUpdates);

    expect(config).toEqual({
      ...normal,
      plugins: [...(normal.plugins ?? []), LOCAL_HTTP_PLUGIN],
      updates: { url: 'https://u.expo.dev/x', enabled: false },
    });
  });

  it.each([
    ['staging', false],
    ['production', false],
    ['development', true],
  ] as const)(
    'no vale para %s (en EAS: %s): ninguna app que se instale la lleva',
    (variant, onEas) => {
      expect(() => resolveE2eBuild('1', variant, onEas)).toThrow(/E2E_BUILD/);
      process.env.E2E_BUILD = '1';
      process.env.APP_VARIANT = variant;
      if (onEas) {
        process.env.EAS_BUILD = 'true';
      }
      expect(() => createConfig(withUpdates)).toThrow(/E2E_BUILD/);
    },
  );

  it('un valor que no es 1 falla en vez de ignorarse', () => {
    expect(() => resolveE2eBuild('true', 'development', false)).toThrow(/E2E_BUILD "true"/);
  });

  it('el plugin solo añade el permiso de `http` a la aplicación del manifiesto', async () => {
    const application = { $: { 'android:name': '.MainApplication' } };
    const config: ExportedConfig = withLocalHttp({ name: 'evocoach', slug: 'evocoach' });
    const mod = config.mods?.android?.manifest as unknown as (props: unknown) => Promise<{
      modResults: unknown;
    }>;
    const { modResults } = await mod({
      ...config,
      modRequest: { nextMod: (next: unknown) => next },
      modResults: { manifest: { $: {}, application: [application] } },
    });

    expect(modResults).toEqual({
      manifest: {
        $: {},
        application: [
          { $: { 'android:name': '.MainApplication', 'android:usesCleartextTraffic': 'true' } },
        ],
      },
    });
  });
});
