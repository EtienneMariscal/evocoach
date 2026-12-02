import { isAppError } from '@/core/errors';

import type { LogFields, SafeFields } from './fields';

/**
 * Redacción del registro (CLAUDE.md, regla 4). Dos defensas, porque una sola falla: (1) solo pasan las CLAVES de `LogFields`;
 * (2) de cada una solo pasa un valor con la FORMA de un identificador (sin espacios, sin `@`, sin cifras sueltas), así que una
 * frase, un correo o «72,5» no salen aunque alguien los ponga en un campo permitido. La forma no basta para una palabra suelta
 * (un nombre de pila la cumple): por eso quien escribe una llamada al `logger` solo pasa códigos fijos y descriptores del
 * propio código, y la revisión del PR lo comprueba.
 */

/** Empieza por letra: descarta números solos. */
const TOKEN = /^[A-Za-z][A-Za-z0-9_.:-]{0,63}$/;
/** SQLSTATE (`42501`) y códigos de PostgREST (`PGRST116`): aquí sí valen cifras al principio. */
const SERVER_CODE = /^[A-Za-z0-9_]{1,40}$/;
/** El nombre de un evento: `dominio.accion`, en minúsculas, con al menos un punto. */
const EVENT = /^[a-z][a-z0-9_]*(\.[a-z0-9_]+)+$/;
const MAX_EVENT_LENGTH = 64;
/** Texto que se deja pasar tal cual: una sola «palabra» de identificador (un código, un nombre de clase, un evento). */
const SAFE_TEXT = /^[A-Za-z0-9_.:-]{1,80}$/;

export const REDACTED = '[redacted]';
export const INVALID_EVENT = 'log.invalid_event';

const STRING_FIELDS: Readonly<Record<string, RegExp>> = {
  code: TOKEN,
  kind: TOKEN,
  source: TOKEN,
  name: TOKEN,
  reason: TOKEN,
  serverCode: SERVER_CODE,
};
const NUMBER_FIELDS: ReadonlySet<string> = new Set(['status', 'attempt', 'count', 'durationMs']);
const BOOLEAN_FIELDS: ReadonlySet<string> = new Set(['retryable']);
const MAX_NUMBER = 3_600_000;

/** `true` si el nombre del evento es válido. */
export function isValidEvent(event: unknown): event is string {
  return typeof event === 'string' && event.length <= MAX_EVENT_LENGTH && EVENT.test(event);
}

/** El nombre del evento, o `log.invalid_event` si no tiene la forma `dominio.accion` (nunca se manda texto libre). */
export function sanitizeEvent(event: unknown): string {
  return isValidEvent(event) ? event : INVALID_EVENT;
}

/** Texto de un error ajeno (su `message`): solo si es una «palabra» de identificador; cualquier otra cosa se oculta. */
export function safeText(value: unknown): string {
  return typeof value === 'string' && SAFE_TEXT.test(value) ? value : REDACTED;
}

/** `true` si el valor tiene forma de identificador (para etiquetas y tipos de excepción). */
export function isSafeToken(value: unknown): value is string {
  return typeof value === 'string' && SAFE_TEXT.test(value);
}

/** Filtra un objeto de campos: descarta las claves que no están permitidas y los valores que no tienen la forma esperada. */
export function sanitizeFields(input: unknown): SafeFields {
  if (typeof input !== 'object' || input === null) {
    return {};
  }
  const out: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(input)) {
    const pattern = STRING_FIELDS[key];
    if (pattern !== undefined) {
      if (typeof value === 'string' && pattern.test(value)) {
        out[key] = value;
      }
    } else if (NUMBER_FIELDS.has(key)) {
      if (
        typeof value === 'number' &&
        Number.isInteger(value) &&
        value >= 0 &&
        value <= MAX_NUMBER
      ) {
        out[key] = value;
      }
    } else if (BOOLEAN_FIELDS.has(key) && typeof value === 'boolean') {
      out[key] = value;
    }
  }
  return out;
}

/**
 * Lo que se puede saber de un error sin mirar su mensaje: para un `AppError`, su código, tipo y `cause` (que ya solo guarda
 * identificadores, ADR 0018); para cualquier otro, el nombre de su clase. Nunca el `message`, `details` ni `hint`.
 */
export function describeError(error: unknown): SafeFields {
  if (isAppError(error)) {
    const fields: LogFields = {
      code: error.code,
      kind: error.kind,
      retryable: error.retryable,
      source: error.cause?.source,
      name: error.cause?.name,
      serverCode: error.cause?.code,
      status: error.cause?.status,
    };
    return sanitizeFields(fields);
  }
  if (error instanceof Error) {
    return sanitizeFields({ name: error.name });
  }
  return {};
}
