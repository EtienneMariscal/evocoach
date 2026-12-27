import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

import type { ConfigContext, ExpoConfig } from 'expo/config';

/**
 * Variantes de la app (plan §10.2). Cada una tiene su propio applicationId, así que se pueden
 * instalar las tres a la vez en el mismo móvil. La base estática está en `app.json`; aquí solo se
 * sobreescribe lo que cambia por variante. EAS fija `APP_VARIANT` desde cada perfil de `eas.json`.
 */
export const APP_VARIANTS = ['development', 'staging', 'production'] as const;
export type AppVariant = (typeof APP_VARIANTS)[number];

/**
 * ApplicationId base, DEFINITIVO (T0.1, ADR 0001): el dominio `evocoach.es` escrito al revés. Es el de la app que ya existe en
 * Play Console y es permanente: cambiarlo obligaría a publicar otra app, sin usuarios ni reseñas. `__tests__/app-config.test.ts`
 * lo fija con su valor literal para que no cambie por accidente. Las variantes `development` y `staging` nunca se publican.
 */
export const BASE_APPLICATION_ID = 'es.evocoach';

const APP_NAME = 'evocoach';

/**
 * Sentry (T2.10, ADR 0021). El plugin sube los sourcemaps durante el build nativo. `url` fija la región UE: sin ella usaría
 * la de EE. UU. (`sentry.io`) y la subida iría al sitio equivocado. La organización y el proyecto salen de `SENTRY_ORG` y
 * `SENTRY_PROJECT` (variables de EAS, no secretas) y el token de `SENTRY_AUTH_TOKEN` (variable de EAS, SECRETA, nunca en el
 * repositorio). La cadena vacía, y no `undefined`, evita el aviso «Missing config» del plugin: el SDK ya usa esas variables.
 * En `development` no se sube nada (un cliente de desarrollo no tiene sourcemaps que importen).
 */
export const SENTRY_EU_URL = 'https://de.sentry.io/';

const VARIANT_SUFFIX: Record<AppVariant, string> = {
  development: '.dev',
  staging: '.staging',
  production: '',
};

const VARIANT_LABEL: Record<AppVariant, string> = {
  development: ' (Dev)',
  staging: ' (Staging)',
  production: '',
};

/** Sin `APP_VARIANT` (p. ej. `npm start` en local) se usa `development`. */
export function resolveVariant(raw: string | undefined): AppVariant {
  if (raw === undefined || raw === '') {
    return 'development';
  }
  const variant = APP_VARIANTS.find((candidate) => candidate === raw);
  if (variant === undefined) {
    throw new Error(
      `APP_VARIANT "${raw}" no es válido. Valores permitidos: ${APP_VARIANTS.join(', ')}.`,
    );
  }
  return variant;
}

/**
 * Enlaces de invitación (T3.2, ADR 0026). `INVITE_LINK_HOST` (variable de EAS por perfil, no secreta) es el dominio de los
 * App Links `https://<dominio>/invite/<código>`. Sin ella no hay filtro de intents ni enlace en el mensaje de compartir: se
 * pone solo cuando el dominio está confirmado (T0.1) y sirve su `/.well-known/assetlinks.json` con el applicationId de esa
 * variante y la huella SHA-256 de su firma. Una variable mal escrita rompe la compilación, no se ignora.
 *
 * La expresión es COPIA de `src/core/config/invite-link-host.ts` (la app la usa al leer el dominio): el cargador de Expo
 * evalúa este fichero con `require` de Node y no resuelve imports a ficheros `.ts`. `__tests__/app-config.test.ts` exige
 * que las dos acepten y rechacen lo mismo.
 */
export const INVITE_LINK_HOST_PATTERN =
  /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

export function resolveInviteLinkHost(raw: string | undefined): string | null {
  if (raw === undefined || raw === '') {
    return null;
  }
  if (!INVITE_LINK_HOST_PATTERN.test(raw)) {
    throw new Error(
      `INVITE_LINK_HOST "${raw}" no es válido: debe ser un dominio en minúsculas, sin esquema, puerto ni ruta (p. ej. evocoach.es).`,
    );
  }
  return raw;
}

/** App Link verificado (`autoVerify`) de las rutas `/invite/…` del dominio. Android lo comprueba al instalar contra `assetlinks.json`. */
export function inviteLinkIntentFilter(host: string) {
  return {
    action: 'VIEW',
    autoVerify: true,
    data: [{ scheme: 'https', host, pathPrefix: '/invite/' }],
    category: ['BROWSABLE', 'DEFAULT'],
  };
}

/**
 * Avisos push en Android (T8.6, ADR 0075). `google-services.json` identifica la app ante Firebase para que Expo pueda dar el token del
 * dispositivo. NO está en el repositorio: en EAS llega como variable de tipo fichero `GOOGLE_SERVICES_JSON` (su valor es la ruta en la
 * máquina de la build) y en local puede dejarse un `google-services.json` en la raíz (git lo ignora). Sirve el mismo fichero para todas las
 * variantes cuyo applicationId esté dado de alta en el proyecto de Firebase. La clave de cuenta de servicio con la que Expo ENVÍA (FCM V1)
 * es secreta y solo se sube a EAS: nunca pasa por aquí.
 */
export const GOOGLE_SERVICES_FILE = './google-services.json';

export function resolveGoogleServicesFile(
  fromEnv: string | undefined,
  hasLocalFile: boolean,
): string | null {
  if (fromEnv !== undefined && fromEnv !== '') {
    return fromEnv;
  }
  return hasLocalFile ? GOOGLE_SERVICES_FILE : null;
}

/**
 * Actualizaciones sin build (ADR 0088). Una actualización solo llega a las builds con su misma `runtimeVersion`, así que tiene que cambiar
 * cuando cambia la parte nativa: si no, el JavaScript nuevo llamaría a un módulo que esa build no lleva y la app se cerraría al abrirse.
 *
 * Se calcula de ficheros del repositorio: los paquetes con código nativo de `package-lock.json`, la parte nativa de `app.json` y el contenido
 * de los plugins propios (`plugins/`), que cambian el código nativo sin que cambie su ruta. No se usa
 * `{ policy: 'fingerprint' }`: tiene en cuenta `google-services.json`, que está en el servidor de EAS y no en el PC, y EAS hace FALLAR la build si
 * los dos no obtienen el mismo valor. Por eso aquí no puede entrar nada que dependa del entorno ni de `node_modules`.
 */
export const NATIVE_PACKAGE =
  /(?:^|\/)node_modules\/(?:expo(?:-[^/]+)?|@expo\/(?:dom-webview|log-box)|(?:@sentry\/)?react-native(?:-[^/]+)?)$/;

type LockPackages = Record<string, { version?: string }>;
type NativeConfig = Pick<ExpoConfig, 'version' | 'plugins' | 'android'>;

export function resolveRuntimeVersion(
  app: NativeConfig,
  packages: LockPackages,
  localPlugins: readonly string[] = [],
): string {
  const native = Object.entries(packages)
    .filter(([location]) => NATIVE_PACKAGE.test(location))
    .map(([location, { version }]) => `${location}@${version ?? ''}`)
    .sort();
  const hash = createHash('sha256')
    .update(JSON.stringify([native, app.plugins, app.android, localPlugins]))
    .digest('hex')
    .slice(0, 12);
  return `${app.version ?? '0'}-${hash}`;
}

/** El contenido de los plugins propios. Git puede guardar los finales de línea de otra forma en Windows y en EAS: se igualan. */
export function readLocalPlugins(plugins: NativeConfig['plugins'], root = __dirname): string[] {
  return (plugins ?? [])
    .map((plugin) => (Array.isArray(plugin) ? plugin[0] : plugin))
    .filter((name) => name?.startsWith('./') === true)
    .map((file) => readFileSync(path.join(root, file as string), 'utf8').replace(/\r\n/g, '\n'));
}

function readJson<T>(file: string): T {
  return JSON.parse(readFileSync(path.join(__dirname, file), 'utf8')) as T;
}

/**
 * «Mostrar sobre otras aplicaciones»: la plantilla nativa de Expo lo declara siempre, pero solo lo usan las herramientas de desarrollo de React
 * Native. Lo que se instala fuera del equipo no lo pide (T10.5). No cambia `runtimeVersion`: ningún código de la app depende de él.
 */
export const DEV_ONLY_PERMISSION = 'android.permission.SYSTEM_ALERT_WINDOW';

/**
 * La app de las pruebas E2E del CI (T10.4, ADR 0098): `E2E_BUILD=1` permite `http` hacia el Supabase del emulador y apaga las actualizaciones, para
 * que las pruebas no dependan de internet. Solo con la variante `development` y nunca en EAS: así no puede acabar en una app que se instale.
 */
export const LOCAL_HTTP_PLUGIN = './plugins/with-local-http.cjs';

export function resolveE2eBuild(
  raw: string | undefined,
  variant: AppVariant,
  onEas: boolean,
): boolean {
  if (raw === undefined || raw === '') {
    return false;
  }
  if (raw !== '1') {
    throw new Error(`E2E_BUILD "${raw}" no es válido: usa 1 o no la pongas.`);
  }
  if (variant !== 'development' || onEas) {
    throw new Error('E2E_BUILD solo vale para la variante development y fuera de EAS (ADR 0098).');
  }
  return true;
}

export default function createConfig({ config }: ConfigContext): ExpoConfig {
  const variant = resolveVariant(process.env.APP_VARIANT);
  const e2eBuild = resolveE2eBuild(
    process.env.E2E_BUILD,
    variant,
    process.env.EAS_BUILD === 'true',
  );
  const inviteLinkHost = resolveInviteLinkHost(process.env.INVITE_LINK_HOST);
  const googleServicesFile = resolveGoogleServicesFile(
    process.env.GOOGLE_SERVICES_JSON,
    existsSync(GOOGLE_SERVICES_FILE),
  );
  // Sin el fichero la build saldría «bien» y los avisos fallarían ya en el móvil: mejor que falle aquí, antes de gastar la build entera.
  if (
    googleServicesFile === null &&
    process.env.EAS_BUILD === 'true' &&
    process.env.EAS_BUILD_PLATFORM === 'android'
  ) {
    throw new Error(
      'Falta google-services.json: crea la variable de fichero GOOGLE_SERVICES_JSON en el entorno de EAS de este perfil (docs/runbooks/push-android.md).',
    );
  }

  const app = readJson<{ expo: NativeConfig }>('app.json').expo;

  return {
    ...config,
    // `slug` es el mismo en todas las variantes: identifica el proyecto en EAS.
    slug: config.slug ?? APP_NAME,
    name: `${APP_NAME}${VARIANT_LABEL[variant]}`,
    // Del fichero y no de `config`: Expo puede haberle añadido valores propios de cada máquina.
    runtimeVersion: resolveRuntimeVersion(
      app,
      readJson<{ packages: LockPackages }>('package-lock.json').packages,
      readLocalPlugins(app.plugins),
    ),
    ...(e2eBuild ? { updates: { ...config.updates, enabled: false } } : null),
    // Un esquema por variante: evita que dos instalaciones se disputen los enlaces profundos.
    scheme: variant === 'production' ? APP_NAME : `${APP_NAME}-${variant}`,
    android: {
      ...config.android,
      package: `${BASE_APPLICATION_ID}${VARIANT_SUFFIX[variant]}`,
      blockedPermissions: [
        ...(config.android?.blockedPermissions ?? []),
        ...(variant === 'development' ? [] : [DEV_ONLY_PERMISSION]),
      ],
      ...(googleServicesFile === null ? null : { googleServicesFile }),
      ...(inviteLinkHost === null
        ? null
        : {
            intentFilters: [
              ...(config.android?.intentFilters ?? []),
              inviteLinkIntentFilter(inviteLinkHost),
            ],
          }),
    },
    plugins: [
      ...(config.plugins ?? []),
      [
        '@sentry/react-native/expo',
        {
          url: SENTRY_EU_URL,
          organization: process.env.SENTRY_ORG ?? '',
          project: process.env.SENTRY_PROJECT ?? '',
          disableAutoUpload: variant === 'development',
        },
      ],
      ...(e2eBuild ? [LOCAL_HTTP_PLUGIN] : []),
    ],
    extra: {
      ...config.extra,
      appVariant: variant,
      ...(inviteLinkHost === null ? null : { inviteLinkHost }),
    },
  };
}
