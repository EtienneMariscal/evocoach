import access from './locales/es/access.json';
import announcements from './locales/es/announcements.json';
import auth from './locales/es/auth.json';
import checkins from './locales/es/checkins.json';
import clients from './locales/es/clients.json';
import common from './locales/es/common.json';
import dashboard from './locales/es/dashboard.json';
import errors from './locales/es/errors.json';
import feedback from './locales/es/feedback.json';
import invitations from './locales/es/invitations.json';
import legal from './locales/es/legal.json';
import library from './locales/es/library.json';
import links from './locales/es/links.json';
import navigation from './locales/es/navigation.json';
import notifications from './locales/es/notifications.json';
import onboarding from './locales/es/onboarding.json';
import photos from './locales/es/photos.json';
import plans from './locales/es/plans.json';
import privacy from './locales/es/privacy.json';
import reminders from './locales/es/reminders.json';
import reports from './locales/es/reports.json';
import settings from './locales/es/settings.json';
import sync from './locales/es/sync.json';
import today from './locales/es/today.json';
import tracking from './locales/es/tracking.json';
import week from './locales/es/week.json';
import workouts from './locales/es/workouts.json';

/**
 * Textos de la app, un fichero JSON por espacio de nombres y por idioma (plan §8.3). Cada feature añade el suyo
 * (`plans`, `tracking`…) en `locales/<idioma>/<feature>.json` y lo registra aquí; la forma de estos objetos da su tipo a las
 * claves de `t(…)` (ver `i18next.d.ts`): una clave que no existe no compila.
 *
 * Añadir un idioma (catalán, inglés: fase 2) = copiar `locales/es` a `locales/<idioma>`, traducir y registrarlo aquí y en
 * `SUPPORTED_LANGUAGES`. `npm run i18n:check` exige que tenga las mismas claves que `es`.
 */
export const resources = {
  es: {
    common,
    errors,
    feedback,
    access,
    announcements,
    auth,
    onboarding,
    navigation,
    notifications,
    reminders,
    reports,
    settings,
    sync,
    invitations,
    clients,
    dashboard,
    legal,
    links,
    library,
    checkins,
    photos,
    plans,
    privacy,
    today,
    tracking,
    week,
    workouts,
  },
} as const;

/** Espacio de nombres por defecto: `t('appName')` equivale a `t('common:appName')`. */
export const defaultNS = 'common';

export const SUPPORTED_LANGUAGES = ['es'] as const;
export type AppLanguage = (typeof SUPPORTED_LANGUAGES)[number];

/** Idioma que se usa cuando el del dispositivo no está soportado, y el de respaldo de cualquier clave sin traducir. */
export const FALLBACK_LANGUAGE: AppLanguage = 'es';
