import type { Breadcrumb, ErrorEvent } from '@sentry/react-native';

import { isSafeToken, isValidEvent, safeText, sanitizeFields } from '../redact';

/**
 * Limpieza de lo que sale hacia Sentry (ADR 0021, plan §7.2 «Sentry sin PII»). Sentry manda SIEMPRE la URL y la query de la
 * petición, y su SDK recoge migas de pan de consola, red, toques y navegación: aquí se quita todo lo que pueda llevar datos de
 * una persona y solo se deja lo que se conoce. Es una LISTA DE PERMITIDOS (lo no listado se descarta), no una lista de
 * prohibidos: un campo nuevo de una versión futura del SDK no se cuela solo.
 */

/** Migas de pan que se conservan: las del `logger` y el ciclo de vida de la app; de la red, solo método, estado y ruta limpia. */
const BREADCRUMB_CATEGORIES: ReadonlySet<string> = new Set(['app', 'app.lifecycle']);
const NETWORK_CATEGORIES: ReadonlySet<string> = new Set(['xhr', 'fetch', 'http']);

/** Contextos del evento que se conservan (sistema, app, dispositivo sin nombre, motor JS) y los del `logger`. */
const CONTEXT_ALLOWLIST: ReadonlySet<string> = new Set([
  'os',
  'app',
  'device',
  'runtime',
  'culture',
  'react_native_context',
  'trace',
  'log',
]);

/** Un segmento de ruta que parece un nombre de endpoint (`rest`, `v1`, `rpc`, `complete_onboarding`) y no un identificador. */
const ROUTE_WORD = /^[A-Za-z_][A-Za-z0-9_-]{0,40}$/;
const URL_PARTS = /^(https?:\/\/[^/?#]+)?([^?#]*)/;

/**
 * La URL sin query ni fragmento y con todo segmento que no sea una palabra de endpoint cambiado por `:id`: un UUID, un correo
 * o el nombre de un fichero de Storage no salen. Sin `URL` (en Hermes sin polyfill no tiene `hostname`).
 */
export function scrubUrl(raw: unknown): string {
  if (typeof raw !== 'string') {
    return REDACTED_URL;
  }
  const parts = URL_PARTS.exec(raw);
  if (parts === null) {
    return REDACTED_URL;
  }
  const [, origin = '', path = ''] = parts;
  const segments = path
    .split('/')
    .map((segment) => (segment === '' || ROUTE_WORD.test(segment) ? segment : ':id'));
  return `${origin}${segments.join('/')}`;
}

const REDACTED_URL = '[redacted-url]';

/** `null` descarta la miga. Lo que se conserva se reconstruye campo a campo, no se copia. */
export function scrubBreadcrumb(breadcrumb: Breadcrumb): Breadcrumb | null {
  const category = breadcrumb.category;
  if (category === undefined) {
    return null;
  }
  if (NETWORK_CATEGORIES.has(category)) {
    const data = breadcrumb.data ?? {};
    const status: unknown = data.status_code;
    return {
      category,
      type: 'http',
      ...(breadcrumb.level === undefined ? {} : { level: breadcrumb.level }),
      ...(breadcrumb.timestamp === undefined ? {} : { timestamp: breadcrumb.timestamp }),
      data: {
        ...(isSafeToken(data.method) ? { method: data.method } : {}),
        ...(typeof status === 'number' && Number.isInteger(status) ? { status_code: status } : {}),
        url: scrubUrl(data.url),
      },
    };
  }
  if (!BREADCRUMB_CATEGORIES.has(category)) {
    return null;
  }
  const message = breadcrumb.message;
  return {
    category,
    ...(breadcrumb.level === undefined ? {} : { level: breadcrumb.level }),
    ...(breadcrumb.timestamp === undefined ? {} : { timestamp: breadcrumb.timestamp }),
    // Los del `logger` llevan un evento (`dominio.accion`); los del ciclo de vida, un estado fijo en `data`.
    ...(isValidEvent(message) ? { message } : {}),
    data: { ...sanitizeFields(breadcrumb.data), ...lifecycleState(breadcrumb.data) },
  };
}

function lifecycleState(data: Breadcrumb['data']): Record<string, string> {
  const state: unknown = data?.state;
  return isSafeToken(state) ? { state } : {};
}

function scrubTags(tags: ErrorEvent['tags']): ErrorEvent['tags'] {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(tags ?? {})) {
    if (isSafeToken(key) && isSafeToken(value)) {
      out[key] = value;
    }
  }
  return out;
}

function scrubContexts(contexts: ErrorEvent['contexts']): ErrorEvent['contexts'] {
  const out: NonNullable<ErrorEvent['contexts']> = {};
  for (const [key, value] of Object.entries(contexts ?? {})) {
    if (!CONTEXT_ALLOWLIST.has(key) || typeof value !== 'object' || value === null) {
      continue;
    }
    const fields = value as Record<string, unknown>;
    if (key === 'log') {
      out[key] = { ...sanitizeFields(fields) };
    } else if (key === 'device') {
      // El nombre del dispositivo lo puede haber puesto la persona («Móvil de María»).
      const { name: _name, ...rest } = fields;
      out[key] = rest;
    } else {
      out[key] = fields;
    }
  }
  return out;
}

/**
 * `beforeSend`: devuelve el evento reducido a lo conocido. Se quitan el usuario, la petición (URL y query), `extra`, el nombre
 * del servidor y la transacción (el nombre de la ruta, que puede llevar el correo); el MENSAJE de cada excepción solo se deja
 * si es una «palabra» de identificador (un código de `AppError`, un nombre de evento): el de un error cualquiera puede repetir
 * lo que escribió la persona. La traza (rutas del bundle y funciones) sí se conserva: es lo que sirve para arreglarlo.
 */
export function scrubEvent(event: ErrorEvent): ErrorEvent {
  const {
    user: _user,
    request: _request,
    extra: _extra,
    server_name: _serverName,
    transaction: _transaction,
    // `captureMessage` puede rellenar `logentry` (mensaje y parámetros) además de `message`: el texto ya sale por `message`.
    logentry: _logentry,
    ...kept
  } = event;
  return {
    ...kept,
    tags: scrubTags(event.tags),
    contexts: scrubContexts(event.contexts),
    breadcrumbs: (event.breadcrumbs ?? [])
      .map(scrubBreadcrumb)
      .filter((crumb): crumb is Breadcrumb => crumb !== null),
    ...(event.message === undefined ? {} : { message: safeText(event.message) }),
    ...(event.exception?.values === undefined
      ? {}
      : {
          exception: {
            ...event.exception,
            values: event.exception.values.map((exception) => ({
              ...exception,
              type: isSafeToken(exception.type) ? exception.type : 'Error',
              value: exception.value === undefined ? undefined : safeText(exception.value),
            })),
          },
        }),
  };
}
