import { formatLocalDay } from '@/core/utils/format-date';

/** Un día `YYYY-MM-DD` como se lee en voz alta (`7 de diciembre de 2026`); si no es un día que exista, el propio texto. */
export const formatDay = formatLocalDay;
