import { parseDayInput } from '@/core/utils/day-input';

/** El primer año que admite la base de datos (`body_measurements_date_range` y `progress_photos_date_range`: del 1-1-2000 al 31-12-2100). */
export const DAY_MIN_YEAR = 2000;

/** Códigos de validación (no textos) del campo del día: la pantalla los traduce con su propio espacio de textos. */
export type DayFieldErrorCode = 'dateInvalid' | 'dateRange' | 'dateFuture';

/**
 * Lo que está mal en el campo «día» (`dd/mm/aaaa`) de un registro del cliente (peso, medidas), o `null` si está bien. `today` es el
 * día de hoy (`YYYY-MM-DD`, del dispositivo): no se registra nada de un día que no ha llegado. El orden es: que exista, que no sea
 * anterior al 2000 (la base lo rechaza) y que no sea posterior a hoy.
 */
export function dayFieldError(text: string, today: string): DayFieldErrorCode | null {
  const iso = parseDayInput(text);
  if (iso === null) {
    return 'dateInvalid';
  }
  if (Number(iso.slice(0, 4)) < DAY_MIN_YEAR) {
    return 'dateRange';
  }
  return iso > today ? 'dateFuture' : null;
}
