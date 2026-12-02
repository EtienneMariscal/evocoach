import { init } from '@sentry/react-native';

import { scrubBreadcrumb, scrubEvent } from './scrub';

/** Integraciones por defecto que recogen lo que no debe salir: la URL y el agente de la petición, pantallas y jerarquía de vistas. */
const DROPPED_INTEGRATIONS: ReadonlySet<string> = new Set([
  'HttpContext',
  'Screenshot',
  'ViewHierarchy',
  'LogEnricher',
  'MobileReplay',
  'Feedback',
  'Spotlight',
]);

/** Tope de migas de pan por evento (por defecto 100): `scrubBreadcrumb` ya deja pasar muy pocas categorías. */
const MAX_BREADCRUMBS = 50;

export type SentryConfig = {
  /** DSN de un proyecto de la región UE (`readSentryDsn()` ya lo ha comprobado). */
  readonly dsn: string;
  /** Variante de la app: `development`, `staging` o `production`. */
  readonly environment: string;
};

/**
 * Inicia Sentry con la configuración de privacidad del proyecto (plan §7.2 y §12; ADR 0021):
 *   - sin datos personales por defecto (`sendDefaultPii: false`), sin repetición de sesión (captaría pantallas de salud), sin
 *     capturas de pantalla ni jerarquía de vistas, sin comentarios del usuario, sin registros de consola;
 *   - sin trazas de rendimiento (llegan en T10.2 con su propia limpieza: el nombre de una transacción lleva la ruta);
 *   - todo evento y toda miga de pan pasan por `scrubEvent` / `scrubBreadcrumb` (lista de permitidos);
 *   - `release` y `dist` no se fijan: el SDK usa los del binario (`paquete@versión+código`), que son los mismos con los que
 *     el build sube los sourcemaps.
 * La sesión (la persona) nunca se asocia: no se llama a `setUser`.
 */
export function initSentry({ dsn, environment }: SentryConfig): void {
  init({
    dsn,
    environment,
    sendDefaultPii: false,
    enableLogs: false,
    attachScreenshot: false,
    attachViewHierarchy: false,
    enableUserInteractionTracing: false,
    enableCaptureFailedRequests: false,
    enableAutoPerformanceTracing: false,
    enableNativeFramesTracking: false,
    // Migas de pan nativas de Android/iOS que no hacen falta (red, eventos del sistema, componentes de la app).
    enableNetworkEventBreadcrumbs: false,
    enableSystemEventBreadcrumbs: false,
    enableAppComponentBreadcrumbs: false,
    maxBreadcrumbs: MAX_BREADCRUMBS,
    beforeSend: scrubEvent,
    beforeBreadcrumb: scrubBreadcrumb,
    integrations: (defaults) =>
      defaults.filter((integration) => !DROPPED_INTEGRATIONS.has(integration.name)),
  });
}
