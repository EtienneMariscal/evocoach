import { formatLongDate } from '@/core/utils/format-date';
import { localDateToDate } from '@/core/utils/local-date';

/** Un día `YYYY-MM-DD` como se lee en voz alta (`7 de diciembre de 2026`); si no es un día que exista, el propio texto. */
export function formatDay(localDate: string): string {
  const date = localDateToDate(localDate);
  return date === null ? localDate : formatLongDate(date);
}
