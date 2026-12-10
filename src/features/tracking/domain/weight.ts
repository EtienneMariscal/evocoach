import { daysBetween } from '@/core/utils/local-date';

/**
 * Peso del cliente (T5.6, ADR 0050). TypeScript puro. Un registro de peso es una fila de `body_measurements` de tipo `weight`:
 * un valor por día (clave natural `(client_id, local_date, type)`), en kilos con dos decimales (`numeric(6, 2)`), de 20 a 500.
 */

/** Los mismos límites que la restricción `body_measurements_value_range` para `weight` (migración 008): la base manda. */
export const WEIGHT_MIN_KG = 20;
export const WEIGHT_MAX_KG = 500;
/** `numeric(6, 2)`: el valor se redondea a centésimas al guardar. */
export const WEIGHT_DECIMALS = 2;

const CENTS = 10 ** WEIGHT_DECIMALS;

/** Un peso registrado: su id (el de la fila), el día (`YYYY-MM-DD`, `local_date`) y los kilos. */
export type WeightEntry = {
  readonly id: string;
  readonly localDate: string;
  readonly valueKg: number;
};

/** Los registros del más reciente al más antiguo (por día; el orden de `YYYY-MM-DD` como texto es el del calendario). */
export function sortWeightEntries(entries: readonly WeightEntry[]): readonly WeightEntry[] {
  return [...entries].sort((a, b) =>
    a.localDate < b.localDate ? 1 : a.localDate > b.localDate ? -1 : 0,
  );
}

/** El registro de un día, o `undefined` si ese día no tiene peso. */
export function weightOn(
  entries: readonly WeightEntry[],
  localDate: string,
): WeightEntry | undefined {
  return entries.find((entry) => entry.localDate === localDate);
}

/** El historial con el peso de ese día puesto (sustituye el que hubiera o se añade), en el orden del historial. No modifica la entrada. */
export function withWeight(
  entries: readonly WeightEntry[],
  entry: WeightEntry,
): readonly WeightEntry[] {
  return sortWeightEntries([...entries.filter((e) => e.localDate !== entry.localDate), entry]);
}

/** El historial sin el peso de ese día. No modifica la entrada. */
export function withoutWeight(
  entries: readonly WeightEntry[],
  localDate: string,
): readonly WeightEntry[] {
  return entries.filter((e) => e.localDate !== localDate);
}

/** Kilos → centésimas enteras: las restas se hacen en enteros (`72,4 − 72,1` no da `0,2999…`). */
const toCents = (kg: number) => Math.round(kg * CENTS);

export type WeightSummary = {
  /** El peso más reciente, o `null` si no hay ninguno. */
  readonly latest: WeightEntry | null;
  /** El anterior a él (otro día), o `null` si solo hay uno. */
  readonly previous: WeightEntry | null;
  /** Lo que ha cambiado el último respecto al anterior, en kilos (negativo = ha bajado), o `null` sin anterior. */
  readonly changeKg: number | null;
};

/** El último peso, el anterior y lo que cambió entre los dos. */
export function summarizeWeight(entries: readonly WeightEntry[]): WeightSummary {
  const [latest, previous] = sortWeightEntries(entries);
  if (latest === undefined) {
    return { latest: null, previous: null, changeKg: null };
  }
  if (previous === undefined) {
    return { latest, previous: null, changeKg: null };
  }
  return {
    latest,
    previous,
    changeKg: (toCents(latest.valueKg) - toCents(previous.valueKg)) / CENTS,
  };
}

/** Un punto de la gráfica: dónde cae en el dibujo (coordenadas del `viewBox`) y el registro que representa. */
export type ChartPoint = { readonly x: number; readonly y: number; readonly entry: WeightEntry };

export type WeightChartGeometry = {
  /** Del más antiguo al más reciente. */
  readonly points: readonly ChartPoint[];
  /** Los puntos como los pide `Polyline` (`x,y x,y …`). */
  readonly polyline: string;
  readonly minKg: number;
  readonly maxKg: number;
  readonly first: WeightEntry;
  readonly last: WeightEntry;
};

export type ChartBox = {
  readonly width: number;
  readonly height: number;
  /** Margen interior, para que el trazo y el punto final no se corten en el borde. */
  readonly padding: number;
};

/** Los registros que entran en la gráfica: los más recientes (el historial puede ser largo y la línea no se leería). */
export const CHART_MAX_POINTS = 90;

const round1 = (value: number) => Math.round(value * 10) / 10;

/**
 * La gráfica de líneas del peso (T5.6): el eje horizontal es el CALENDARIO (un hueco de dos semanas se ve como un hueco, no como
 * dos puntos juntos) y el vertical va del mínimo al máximo de lo que se dibuja. Con menos de dos registros no hay línea
 * (`null`). Con todos los pesos iguales la línea va por el medio. Los más recientes son los `CHART_MAX_POINTS` últimos.
 */
export function buildWeightChart(
  entries: readonly WeightEntry[],
  box: ChartBox,
): WeightChartGeometry | null {
  const recent = sortWeightEntries(entries).slice(0, CHART_MAX_POINTS);
  const ascending = [...recent].reverse();
  const first = ascending[0];
  const last = ascending[ascending.length - 1];
  if (first === undefined || last === undefined || ascending.length < 2) {
    return null;
  }
  const span = Math.max(1, daysBetween(first.localDate, last.localDate) ?? 1);
  const values = ascending.map((entry) => entry.valueKg);
  const minKg = Math.min(...values);
  const maxKg = Math.max(...values);
  const innerWidth = box.width - 2 * box.padding;
  const innerHeight = box.height - 2 * box.padding;
  const points = ascending.map((entry) => {
    const elapsed = daysBetween(first.localDate, entry.localDate) ?? 0;
    const ratio = maxKg === minKg ? 0.5 : (entry.valueKg - minKg) / (maxKg - minKg);
    return {
      x: round1(box.padding + (elapsed / span) * innerWidth),
      // El más pesado arriba: el eje de SVG crece hacia abajo.
      y: round1(box.padding + (1 - ratio) * innerHeight),
      entry,
    };
  });
  return {
    points,
    polyline: points.map((point) => `${point.x},${point.y}`).join(' '),
    minKg,
    maxKg,
    first,
    last,
  };
}
