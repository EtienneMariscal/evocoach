const pad = (value: number, length: number) => String(value).padStart(length, '0');

/**
 * `dd/mm/aaaa` → `YYYY-MM-DD` (el día «de día» de la regla 9). Admite `/`, `-` y `.` como separador, día y mes de una o dos cifras
 * y el año con cuatro. Un día que no existe (31/02, 29/02 de un año sin bisiesto) no es una fecha: devuelve `null`. No mira el
 * rango del año: cada formulario tiene el suyo (el de la base de datos de lo que guarda).
 */
export function parseDayInput(text: string): string | null {
  const match = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(text.trim());
  if (match === null) {
    return null;
  }
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  const iso = `${pad(year, 4)}-${pad(month, 2)}-${pad(day, 2)}`;
  // Se pasa por el calendario (UTC: sin husos ni horario de verano): un día que no existe en ese mes (31/02, el mes 13, el día 0) se
  // desborda al mes o al año siguiente y ya no da el mismo texto. `setUTCFullYear` y no `Date.UTC`: este toma un año de 0 a 99 como
  // 1900 + año y un 0099 se leería como 1999.
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  return date.toISOString().slice(0, 10) === iso ? iso : null;
}

/**
 * Un día como se escribe en un campo (`dd/mm/aaaa`): lo que pone un botón «Hoy». Usa el día de la zona horaria del dispositivo
 * (`getDate()`…), no el de UTC: a las 00:30 de Madrid el día de UTC todavía es el anterior.
 */
export function formatDayInput(date: Date): string {
  return `${pad(date.getDate(), 2)}/${pad(date.getMonth() + 1, 2)}/${pad(date.getFullYear(), 4)}`;
}
