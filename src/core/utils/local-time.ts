/**
 * Horas «de reloj» (`HH:MM`, 24 h) que escribe una persona o que guarda la base como `time`. Sin fecha ni zona horaria: las 22:00 son las
 * 22:00 de donde esté quien las lee.
 */

const TYPED = /^(\d{1,2})(?:[:.,]?(\d{2}))?$/;
const STORED = /^(\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?$/;

const inRange = (hours: number, minutes: number): boolean => hours <= 23 && minutes <= 59;

const pad = (part: number): string => String(part).padStart(2, '0');

/**
 * Lee la hora que ha escrito una persona y la devuelve como `HH:MM`, o `null` si no lo es. El teclado numérico de muchos móviles no tiene
 * los dos puntos, así que vale «22:00», «22.00», «22,00», «2200», «730» (07:30) y una hora sola, «22» o «7». «24:00» no es una hora.
 */
export function parseLocalTime(text: string): string | null {
  const match = TYPED.exec(text.trim());
  if (match === null) {
    return null;
  }
  const hours = Number(match[1]);
  const minutes = Number(match[2] ?? '0');
  return inRange(hours, minutes) ? `${pad(hours)}:${pad(minutes)}` : null;
}

/** La hora que devuelve la base (`time` llega como `22:00:00`) como `HH:MM`, o `null` si no tiene esa forma. */
export function localTimeFromDb(value: string): string | null {
  const match = STORED.exec(value);
  if (match === null || !inRange(Number(match[1]), Number(match[2]))) {
    return null;
  }
  return `${match[1]}:${match[2]}`;
}
