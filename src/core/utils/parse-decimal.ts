// Número decimal tal como lo escribe una persona en es-ES: dígitos con coma o punto como separador decimal (`72,5`, `72.5`,
// `,5`, `72,`). Sin signo, sin separador de miles, sin exponente ni espacios por medio: «1.000» sería ambiguo (¿mil o uno?) y
// los valores de los formularios (gramos, kcal, kilos) no lo necesitan.
const DECIMAL = /^(\d*)(?:[.,](\d*))?$/;

/**
 * Lee `text` como número, o `null` si no lo es (vacío, letras, dos separadores, signo, exponente, demasiado grande).
 *
 * Con `maxFractionDigits`, redondea los decimales de más HACIA ARRIBA en el empate (`72,555` con 2 → `72,56`), igual que el
 * `numeric(p, 2)` de PostgreSQL al guardar. Se hace sobre el texto y no sobre el número: `1.005 * 100` da `100.49999999999999`.
 */
export function parseDecimal(text: string, maxFractionDigits?: number): number | null {
  const match = DECIMAL.exec(text.trim());
  if (match === null) {
    return null;
  }
  const whole = match[1] ?? '';
  const fraction = match[2] ?? '';
  if (whole === '' && fraction === '') {
    return null;
  }
  if (maxFractionDigits === undefined || fraction.length <= maxFractionDigits) {
    const value = Number(`${whole === '' ? '0' : whole}.${fraction === '' ? '0' : fraction}`);
    return Number.isFinite(value) ? value : null;
  }
  const kept = BigInt(`${whole === '' ? '0' : whole}${fraction.slice(0, maxFractionDigits)}`);
  const rounded = fraction.charAt(maxFractionDigits) >= '5' ? kept + 1n : kept;
  const value = Number(rounded) / 10 ** maxFractionDigits;
  return Number.isFinite(value) ? value : null;
}
