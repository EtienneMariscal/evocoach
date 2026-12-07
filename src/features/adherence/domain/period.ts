import { daysBetween, localDateToDate, toLocalDate } from '@/core/utils/local-date';

/**
 * Periodos de días (T5.11, ADR 0051). TypeScript puro. Un periodo es un rango de días de calendario `YYYY-MM-DD`, con los dos
 * extremos incluidos: cuenta días del dispositivo (`local_date`), nunca instantes, así que ni la zona horaria ni el cambio de hora
 * lo mueven.
 */

export type Period = {
  /** Primer día, incluido. */
  readonly from: string;
  /** Último día, incluido. */
  readonly to: string;
};

/** Cuántos días mira un periodo como mucho (los más recientes): un año completo. Evita recorrer rangos absurdos. */
export const MAX_PERIOD_DAYS = 366;

/**
 * Suma `count` días de calendario (negativo, resta). `null` si `localDate` no es un día que exista, si `count` no es un entero o si el
 * resultado se sale de lo que una fecha puede representar.
 */
export function addDays(localDate: string, count: number): string | null {
  const date = localDateToDate(localDate);
  if (date === null || !Number.isInteger(count)) {
    return null;
  }
  // `localDateToDate` da las 12:00 locales: sumar días de calendario ahí no cae en otro día por un cambio de hora.
  date.setDate(date.getDate() + count);
  return Number.isNaN(date.getTime()) ? null : toLocalDate(date);
}

/** Los últimos `days` días que acaban en `end` (incluido): `periodEndingOn('2026-12-07', 7)` va del 1 al 7. `null` si no es válido. */
export function periodEndingOn(end: string, days: number): Period | null {
  if (!Number.isInteger(days) || days < 1 || days > MAX_PERIOD_DAYS) {
    return null;
  }
  const from = addDays(end, -(days - 1));
  return from === null ? null : { from, to: end };
}

/**
 * Los días del periodo, del más antiguo al más reciente. Vacío si algún extremo no es una fecha que exista o si `from` es posterior
 * a `to`. Un periodo de más de `MAX_PERIOD_DAYS` días se queda con los últimos.
 */
export function periodDates(period: Period): readonly string[] {
  const span = daysBetween(period.from, period.to);
  if (span === null || span < 0) {
    return [];
  }
  const count = Math.min(span + 1, MAX_PERIOD_DAYS);
  const dates: string[] = [];
  for (let offset = count - 1; offset >= 0; offset -= 1) {
    const date = addDays(period.to, -offset);
    if (date !== null) {
      dates.push(date);
    }
  }
  return dates;
}
