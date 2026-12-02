import type { LogFields, SafeFields } from './fields';
import { describeError, sanitizeEvent, sanitizeFields } from './redact';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

/**
 * Lo que recibe un destino. `event` y `fields` ya están filtrados. `error` es el objeto original (hace falta su traza): un
 * destino NO debe enviar su `message`, `details` ni `hint` (pueden repetir lo que escribió la persona); el de Sentry lo limpia
 * en `beforeSend` (ADR 0021).
 */
export type LogRecord = {
  readonly level: LogLevel;
  readonly event: string;
  readonly fields: SafeFields;
  readonly error?: unknown;
};

export type LogSink = (record: LogRecord) => void;

const sinks = new Set<LogSink>();

/** Añade un destino (consola, Sentry…). Devuelve la función que lo quita. */
export function addLogSink(sink: LogSink): () => void {
  sinks.add(sink);
  return () => {
    sinks.delete(sink);
  };
}

/** Solo para pruebas: quita todos los destinos. */
export function resetLogSinks(): void {
  sinks.clear();
}

function emit(
  level: LogLevel,
  event: string,
  fields: LogFields | undefined,
  error?: unknown,
): void {
  const record: LogRecord = {
    level,
    event: sanitizeEvent(event),
    // Primero lo que se sabe del error; los campos de la llamada lo completan (y lo pisan si coinciden).
    fields: { ...describeError(error), ...sanitizeFields(fields) },
    ...(error === undefined ? {} : { error }),
  };
  for (const sink of sinks) {
    try {
      sink(record);
    } catch {
      // El registro nunca debe romper la app, ni dejar de llegar a los demás destinos.
    }
  }
}

/**
 * El registro de la app (plan §3.6, CLAUDE.md regla 4). Es lo único que se usa en vez de `console.*`.
 *
 *   debug / info   (evento, campos?)         lo que sirve al desarrollar / un hito normal
 *   warn           (evento, error?, campos?) algo falló pero la app sigue (se guarda como migas de pan)
 *   error          (evento, error?, campos?) un fallo que hay que ver (se envía a Sentry)
 *
 * El evento es `dominio.accion` en minúsculas (`boot.fonts_failed`); los campos, solo los de `LogFields`. Nada de texto libre.
 */
export const logger = {
  debug: (event: string, fields?: LogFields): void => {
    emit('debug', event, fields);
  },
  info: (event: string, fields?: LogFields): void => {
    emit('info', event, fields);
  },
  warn: (event: string, error?: unknown, fields?: LogFields): void => {
    emit('warn', event, fields, error);
  },
  error: (event: string, error?: unknown, fields?: LogFields): void => {
    emit('error', event, fields, error);
  },
};
