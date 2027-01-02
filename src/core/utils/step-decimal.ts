import { parseDecimal } from './parse-decimal';

/** Más decimales que estos no los guarda ningún campo (`numeric(12, 4)`), y la cuenta se hace en enteros. */
const MAX_DECIMALS = 4;

const decimalsOf = (text: string) => /[.,](\d*)$/.exec(text.trim())?.[1]?.length ?? 0;

export type StepOptions = {
  /** Cuánto sube o baja. */
  readonly step: number;
  readonly min?: number | undefined;
  readonly max?: number | undefined;
  /** Desde dónde se cuenta si el campo está vacío. Sin él, un campo vacío no se mueve. */
  readonly from?: number | undefined;
};

/**
 * Lo que queda escrito en un campo de número al pulsar «+» (`1`) o «−» (`-1`), con coma y sin salirse de los límites, o `null` si no se puede
 * mover (ya está en el límite, lo escrito no es un número, o está vacío y no hay desde dónde contar). Conserva los decimales que hay
 * (`72,9` más 0,1 es `73,0`: así el siguiente paso no cambia de tamaño) y cuenta en enteros (`0,1 + 0,2` no da `0,3000…4`).
 */
export function stepDecimal(
  text: string,
  direction: 1 | -1,
  { step, min, max, from }: StepOptions,
): string | null {
  const isEmpty = text.trim() === '';
  const current = isEmpty ? from : parseDecimal(text, MAX_DECIMALS);
  if (current === undefined || current === null) {
    return null;
  }
  if (!isEmpty) {
    const limit = direction === 1 ? max : min;
    if (limit !== undefined && (current - limit) * direction >= 0) {
      return null;
    }
  }
  const sources = [isEmpty ? String(current) : text, String(step)];
  let decimals = Math.min(MAX_DECIMALS, Math.max(...sources.map(decimalsOf)));
  const moved =
    (Math.round(current * 10 ** decimals) + direction * Math.round(step * 10 ** decimals)) /
    10 ** decimals;
  const bounded = Math.min(Math.max(moved, min ?? -Infinity), max ?? Infinity);
  if (bounded !== moved) {
    decimals = Math.min(MAX_DECIMALS, Math.max(decimals, decimalsOf(String(bounded))));
  }
  return bounded.toFixed(decimals).replace('.', ',');
}
