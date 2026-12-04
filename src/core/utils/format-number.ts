/**
 * Un número con decimales en el idioma de la app, con coma decimal en español (`1,1`), y sin ceros de relleno: 89 es `89` y
 * 22,80 es `22,8`. Vale para cifras que se enseñan a una persona (macros, gramos). `maxFractionDigits` redondea (el empate hacia
 * arriba, como el resto de la app). Un valor que no es un número finito devuelve la cadena vacía, y si el motor no tiene `Intl`
 * para el idioma se escribe con punto: nunca lanza.
 */
export function formatDecimal(
  value: number,
  maxFractionDigits: number = 2,
  locale: string = 'es-ES',
): string {
  if (!Number.isFinite(value)) {
    return '';
  }
  try {
    return new Intl.NumberFormat(locale, { maximumFractionDigits: maxFractionDigits }).format(
      value,
    );
  } catch {
    return String(value);
  }
}
