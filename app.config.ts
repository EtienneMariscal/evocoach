import type { ConfigContext, ExpoConfig } from 'expo/config';

/**
 * Variantes de la app (plan §10.2). Cada una tiene su propio applicationId, así que se pueden
 * instalar las tres a la vez en el mismo móvil. La base estática está en `app.json`; aquí solo se
 * sobreescribe lo que cambia por variante. EAS fija `APP_VARIANT` desde cada perfil de `eas.json`.
 */
export const APP_VARIANTS = ['development', 'staging', 'production'] as const;
export type AppVariant = (typeof APP_VARIANTS)[number];

/**
 * ApplicationId base. Es PROVISIONAL: el de producción es permanente en Google Play y depende del
 * dominio y la marca (T0.1, ADR 0001). Mientras `BASE_APPLICATION_ID_CONFIRMED` sea `false`, la
 * variante `production` se niega a evaluarse, así que no se puede compilar por accidente.
 * Las variantes `development` y `staging` nunca se publican y se pueden renombrar sin coste.
 */
export const BASE_APPLICATION_ID = 'app.evocoach';
export const BASE_APPLICATION_ID_CONFIRMED = false;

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

export default function createConfig({ config }: ConfigContext): ExpoConfig {
  const variant = resolveVariant(process.env.APP_VARIANT);
  const inviteLinkHost = resolveInviteLinkHost(process.env.INVITE_LINK_HOST);

  if (variant === 'production' && !BASE_APPLICATION_ID_CONFIRMED) {
    throw new Error(
      'La variante production está bloqueada: el applicationId es permanente en Google Play y aún no ' +
        'está confirmado (T0.1 / ADR 0001). Confírmalo y pon BASE_APPLICATION_ID_CONFIRMED a true.',
    );
  }

  return {
    ...config,
    // `slug` es el mismo en todas las variantes: identifica el proyecto en EAS.
    slug: config.slug ?? APP_NAME,
    name: `${APP_NAME}${VARIANT_LABEL[variant]}`,
    // Un esquema por variante: evita que dos instalaciones se disputen los enlaces profundos.
    scheme: variant === 'production' ? APP_NAME : `${APP_NAME}-${variant}`,
    android: {
      ...config.android,
      package: `${BASE_APPLICATION_ID}${VARIANT_SUFFIX[variant]}`,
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
    ],
    extra: {
      ...config.extra,
      appVariant: variant,
      ...(inviteLinkHost === null ? null : { inviteLinkHost }),
    },
  };
}
