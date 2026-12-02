import type { LogSink } from './logger';

/**
 * Destino de desarrollo: escribe en la consola de Metro. Es el ÚNICO sitio con `console.*` (ESLint lo permite solo aquí) y solo
 * funciona con `__DEV__`: en un build de producción no escribe nada. Con datos de desarrollo (sintéticos) enseña también el
 * error original, que en producción nunca sale del dispositivo sin pasar por la limpieza de Sentry.
 */
export const consoleSink: LogSink = (record) => {
  if (!__DEV__) {
    return;
  }
  const label = `[${record.level}] ${record.event}`;
  const extra = record.error === undefined ? [record.fields] : [record.fields, record.error];
  if (record.level === 'error') {
    console.error(label, ...extra);
  } else if (record.level === 'warn') {
    console.warn(label, ...extra);
  } else {
    console.log(label, ...extra);
  }
};
