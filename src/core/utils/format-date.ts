import { localDateToDate } from './local-date';

/**
 * Una fecha larga en el idioma de la app (`3 de diciembre de 2026`), en la zona horaria del dispositivo. Vale para un instante
 * (caducidad de una invitación) que se enseña a una persona; las fechas «de día» de los registros son `local_date` y no pasan
 * por aquí. Un valor que no es una fecha devuelve la cadena vacía, y si el motor no tiene `Intl` para el idioma se usa el día
 * ISO: nunca lanza.
 */
export function formatLongDate(value: string | Date, locale: string = 'es-ES'): string {
  const date = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  try {
    return new Intl.DateTimeFormat(locale, {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

/**
 * La hora de un instante en el idioma de la app (`16:34`), en la zona horaria del dispositivo. Un valor que no es una fecha
 * devuelve la cadena vacía, y si el motor no tiene `Intl` para el idioma se usa la hora ISO local (`HH:MM`): nunca lanza.
 */
export function formatTime(value: string | Date, locale: string = 'es-ES'): string {
  const date = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  try {
    return new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' }).format(date);
  } catch {
    const pad = (part: number): string => String(part).padStart(2, '0');
    return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  }
}

/**
 * Un día «de día» (`local_date`, `YYYY-MM-DD`) como se lee en voz alta (`7 de diciembre de 2026`): sin que la zona horaria lo
 * mueva al día anterior. Si no es un día que exista, el propio texto.
 */
export function formatLocalDay(localDate: string): string {
  const date = localDateToDate(localDate);
  return date === null ? localDate : formatLongDate(date);
}

/**
 * Un día «de día» (`local_date`, `YYYY-MM-DD`) como título de una fila de la semana (`Miércoles 9`): el día de la semana en letra y
 * el del mes, con la inicial en mayúscula. Sin que la zona horaria lo mueva de día. Un día que no existe se deja tal cual, y si
 * el motor no tiene `Intl` para el idioma, también: nunca lanza.
 */
export function formatLocalWeekday(localDate: string, locale: string = 'es-ES'): string {
  return formatCapitalized(localDate, { weekday: 'long', day: 'numeric' }, locale);
}

/** Lo mismo con el mes (`Jueves, 31 de diciembre`), para encabezar el día de hoy. */
export function formatLocalWeekdayAndMonth(localDate: string, locale: string = 'es-ES'): string {
  return formatCapitalized(localDate, { weekday: 'long', day: 'numeric', month: 'long' }, locale);
}

function formatCapitalized(
  localDate: string,
  options: Intl.DateTimeFormatOptions,
  locale: string,
): string {
  const date = localDateToDate(localDate);
  if (date === null) {
    return localDate;
  }
  try {
    const text = new Intl.DateTimeFormat(locale, options).format(date);
    return text.charAt(0).toLocaleUpperCase(locale) + text.slice(1);
  } catch {
    return localDate;
  }
}
