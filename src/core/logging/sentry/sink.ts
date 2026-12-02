import { addBreadcrumb, captureException, captureMessage, withScope } from '@sentry/react-native';

import type { LogSink } from '../logger';

/**
 * Destino de Sentry. `info` y `warn` quedan como migas de pan (el rastro previo a un fallo, sin crear eventos); `error` crea el
 * evento: con la traza del error si lo hay (su mensaje lo limpia `beforeSend`) o solo el nombre del evento. Los campos ya vienen
 * filtrados por el `logger`. `debug` no sale del dispositivo.
 */
export const sentrySink: LogSink = (record) => {
  if (record.level === 'debug') {
    return;
  }
  if (record.level === 'info' || record.level === 'warn') {
    addBreadcrumb({
      category: 'app',
      level: record.level === 'warn' ? 'warning' : 'info',
      message: record.event,
      data: { ...record.fields },
    });
    return;
  }
  withScope((scope) => {
    scope.setTag('log_event', record.event);
    scope.setContext('log', { ...record.fields });
    if (record.error instanceof Error) {
      captureException(record.error);
    } else {
      captureMessage(record.event, 'error');
    }
  });
};
