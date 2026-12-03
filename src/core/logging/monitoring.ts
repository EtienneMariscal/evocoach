import { readAppVariant, readSentryDsn } from '@/core/config';

import { addLogContextListener, getLogContext } from './context';
import { consoleSink } from './console-sink';
import { addLogSink, logger } from './logger';
import { applySentryContext } from './sentry/context';
import { initSentry } from './sentry/init';
import { sentrySink } from './sentry/sink';

let started = false;
let removeContextListener: (() => void) | null = null;

/**
 * Arranca el registro: el destino de consola (solo en desarrollo) y, si esta compilación trae el DSN de Sentry (UE), Sentry.
 * Se llama UNA vez, al cargar el layout raíz y antes del primer render. Sin DSN (desarrollo) no se manda nada a ningún sitio.
 * Nunca lanza: el registro no puede impedir que la app arranque.
 *
 * Va en un fichero aparte del `logger` para que importar el `logger` (lo hacen las features y las pruebas) no cargue el SDK
 * de Sentry, que es un módulo nativo.
 */
export function startMonitoring(): void {
  if (started) {
    return;
  }
  started = true;
  addLogSink(consoleSink);
  const dsn = readSentryDsn();
  if (dsn === undefined) {
    return;
  }
  try {
    initSentry({ dsn, environment: readAppVariant() });
    addLogSink(sentrySink);
    // Etiquetas del contexto (el rol): las que ya estén fijadas ahora y los cambios que lleguen después.
    applySentryContext(getLogContext());
    removeContextListener = addLogContextListener(applySentryContext);
  } catch (error) {
    logger.warn('monitoring.init_failed', error);
  }
}

/** Solo para pruebas: permite volver a arrancar. */
export function resetMonitoringForTests(): void {
  started = false;
  removeContextListener?.();
  removeContextListener = null;
}
