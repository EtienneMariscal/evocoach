/**
 * El umbral de inactividad del profesional (T8.4, ADR 0072). TypeScript puro. Es `professional_profiles.inactivity_threshold_days`:
 * un cliente se marca como inactivo (`flags` de `get_dashboard`) cuando lleva ese número de días de calendario, o más, sin registrar
 * nada. El servidor lo guarda como `smallint` entre 1 y 30 (`professional_profiles_inactivity_threshold_range`) y se aplica solo
 * cuando `get_dashboard` se llama sin argumento, que es como lo llama el panel.
 */

/** Los extremos que admite la base de datos: mismo rango que `get_dashboard(p_inactive_days)`. */
export const INACTIVITY_THRESHOLD_MIN_DAYS = 1;
export const INACTIVITY_THRESHOLD_MAX_DAYS = 30;

/** Por qué un texto no vale como umbral. La pantalla lo traduce con su propio texto por código. */
export type InactivityThresholdError = 'required' | 'invalid' | 'range';

export type InactivityThresholdParse =
  | { readonly ok: true; readonly days: number }
  | { readonly ok: false; readonly error: InactivityThresholdError };

/**
 * Lee lo que la persona ha escrito: un número ENTERO de días entre 1 y 30. Admite espacios en los bordes y ceros a la izquierda
 * («05»); no admite decimales, signos ni letras (un `3,5` es `invalid`, no se redondea), y un número fuera de rango, por grande
 * que sea, es `range`.
 */
export function parseInactivityThreshold(text: string): InactivityThresholdParse {
  const trimmed = text.trim();
  if (trimmed === '') {
    return { ok: false, error: 'required' };
  }
  if (!/^\d+$/.test(trimmed)) {
    return { ok: false, error: 'invalid' };
  }
  const days = Number(trimmed);
  if (days < INACTIVITY_THRESHOLD_MIN_DAYS || days > INACTIVITY_THRESHOLD_MAX_DAYS) {
    return { ok: false, error: 'range' };
  }
  return { ok: true, days };
}

/** Si lo escrito es un umbral válido y distinto del guardado: lo único que se puede guardar. */
export function isThresholdChange(text: string, saved: number): boolean {
  const parsed = parseInactivityThreshold(text);
  return parsed.ok && parsed.days !== saved;
}
