import { mapSupabaseError, type ErrorKind } from '@/core/errors';
import { logger } from '@/core/logging';

type QueryFailureLevel = 'debug' | 'warn' | 'error';

/**
 * Qué se registra cuando una consulta falla del todo (ADR 0023), según el tipo de error:
 *   debug   `network`: estar sin red es lo normal en un móvil. Solo la consola de desarrollo; la pantalla ya lo enseña.
 *   warn    lo que puede señalar un fallo nuestro o una sesión rota (permisos, sesión, datos, conflicto, límite): una miga de
 *           pan que acompañará a un error posterior, sin avisar a nadie por sí sola.
 *   error   `server` y `unknown`: algo falló que no debería. Llega a Sentry como evento.
 */
const LEVEL_BY_KIND: Readonly<Record<ErrorKind, QueryFailureLevel>> = {
  network: 'debug',
  rate_limited: 'warn',
  auth: 'warn',
  forbidden: 'warn',
  not_found: 'warn',
  conflict: 'warn',
  validation: 'warn',
  server: 'error',
  unknown: 'error',
};

/**
 * `QueryCache.onError`: se llama UNA vez por consulta que falla, cuando ya se agotaron los reintentos. Registra el código y el
 * tipo, nada más: ni la clave de la consulta (puede llevar identificadores) ni el mensaje del error original (puede repetir
 * lo que escribió la persona). No avisa a la persona: eso lo decide la pantalla que usa la consulta (ADR 0023).
 */
export function logQueryError(error: unknown): void {
  const appError = mapSupabaseError(error);
  const level = LEVEL_BY_KIND[appError.kind];
  if (level === 'debug') {
    logger.debug('query.failed', { code: appError.code, kind: appError.kind });
    return;
  }
  logger[level]('query.failed', appError);
}
