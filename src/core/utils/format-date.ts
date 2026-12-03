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
