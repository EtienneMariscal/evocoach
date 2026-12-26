const LOCAL_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;
/** El 1 de enero de 1970 fue jueves (4 en la numeración ISO, de lunes = 1 a domingo = 7). */
const EPOCH_ISO_WEEKDAY = 4;
const DAYS_PER_WEEK = 7;

/** Los días de la semana como en la base de datos: 1 = lunes … 7 = domingo. */
export const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const;
export type Weekday = (typeof WEEKDAYS)[number];

const pad = (value: number, width: number) => String(value).padStart(width, '0');

/**
 * La fecha «de día» (`local_date`, `YYYY-MM-DD`) de un instante en la zona horaria del DISPOSITIVO: es la que la persona vive
 * como «hoy» (no la de UTC, que de madrugada sería otro día). Sin argumento, hoy.
 */
export function toLocalDate(date: Date = new Date()): string {
  return `${pad(date.getFullYear(), 4)}-${pad(date.getMonth() + 1, 2)}-${pad(date.getDate(), 2)}`;
}

/** Los días enteros desde el 1 de enero de 1970 de una fecha `YYYY-MM-DD`, o `null` si no es un día que exista (31 de abril…). */
function toEpochDay(value: string): number | null {
  const match = LOCAL_DATE.exec(value);
  if (match === null) {
    return null;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  // `Date.UTC` toma los años 0–99 como 1900 + año: se fija el año a mano para que `0042-…` sea el año 42.
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  // Un día que no existe (30 de febrero, día 00, 32…) o un mes 00 o 13 se desbordan a OTRO mes (a otro año, si es de diciembre
  // o de enero): basta con comprobar que el mes sigue siendo el pedido.
  return date.getUTCMonth() === month - 1 ? date.getTime() / MS_PER_DAY : null;
}

/**
 * Los días que hay de `from` a `to` (positivo si `to` es posterior), contados en días de calendario: no depende de la zona
 * horaria ni de los cambios de hora. `null` si alguna de las dos no es una fecha válida.
 */
export function daysBetween(from: string, to: string): number | null {
  const start = toEpochDay(from);
  const end = toEpochDay(to);
  return start === null || end === null ? null : end - start;
}

/**
 * La fecha que queda al sumar `days` (positivos o negativos) días de calendario a `value`, o `null` si `value` no es una fecha válida,
 * `days` no es entero o el resultado no cabe en `YYYY-MM-DD` (años 0000–9999). Cuenta días de calendario, no horas: no depende de la
 * zona horaria ni de los cambios de hora.
 */
export function addDays(value: string, days: number): string | null {
  const start = toEpochDay(value);
  if (start === null || !Number.isInteger(days)) {
    return null;
  }
  const date = new Date((start + days) * MS_PER_DAY);
  const result = `${pad(date.getUTCFullYear(), 4)}-${pad(date.getUTCMonth() + 1, 2)}-${pad(date.getUTCDate(), 2)}`;
  // Fuera de 0000–9999 el año no tiene cuatro cifras (o es negativo) y ya no es una fecha `YYYY-MM-DD`.
  return toEpochDay(result) === null ? null : result;
}

/** El día de la semana de una fecha `YYYY-MM-DD` como en la base de datos (`plan_days.weekdays`): 1 = lunes … 7 = domingo. */
export function isoWeekday(value: string): number | null {
  const day = toEpochDay(value);
  if (day === null) {
    return null;
  }
  const offset = (((day + EPOCH_ISO_WEEKDAY - 1) % DAYS_PER_WEEK) + DAYS_PER_WEEK) % DAYS_PER_WEEK;
  return offset + 1;
}

/**
 * Una fecha `YYYY-MM-DD` como `Date` a las 12:00 LOCALES de ese día, para enseñarla con `formatLongDate` sin que la zona horaria la
 * mueva al día anterior (`new Date('2026-12-07')` es medianoche UTC). `null` si no es un día que exista.
 */
export function localDateToDate(value: string): Date | null {
  if (toEpochDay(value) === null) {
    return null;
  }
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(2000, 0, 1, 12);
  date.setFullYear(year ?? 2000, (month ?? 1) - 1, day ?? 1);
  return date;
}
