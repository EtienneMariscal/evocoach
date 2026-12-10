/**
 * Medidas corporales del cliente (T5.7, ADR 0053). TypeScript puro. Una medida es una fila de `body_measurements` de un tipo que NO
 * es el peso (ese es de T5.6): un valor por tipo y día (clave natural `(client_id, local_date, type)`), con dos decimales
 * (`numeric(6, 2)`) y un rango propio de cada tipo (`body_measurements_value_range`, migración 008).
 */

/** Los tipos de medida (los del enum `measure_type` menos `weight`), en el orden en que se enseñan. */
export const MEASUREMENT_TYPES = ['waist', 'hip', 'chest', 'arm', 'thigh', 'body_fat_pct'] as const;
export type MeasurementType = (typeof MEASUREMENT_TYPES)[number];

export function isMeasurementType(value: unknown): value is MeasurementType {
  return MEASUREMENT_TYPES.some((type) => type === value);
}

/** El tipo con el que se abre la pantalla de medidas y el formulario cuando no se pide otro. */
export const DEFAULT_MEASUREMENT_TYPE: MeasurementType = 'waist';

/** La unidad de cada tipo: centímetros, salvo el porcentaje de grasa. */
export type MeasurementUnit = 'cm' | 'percent';

export const MEASUREMENT_UNITS: Readonly<Record<MeasurementType, MeasurementUnit>> = {
  waist: 'cm',
  hip: 'cm',
  chest: 'cm',
  arm: 'cm',
  thigh: 'cm',
  body_fat_pct: 'percent',
};

/** Los mismos límites que `body_measurements_value_range` (migración 008), extremos incluidos: la base manda. */
export const MEASUREMENT_RANGES: Readonly<Record<MeasurementType, { min: number; max: number }>> = {
  waist: { min: 20, max: 300 },
  hip: { min: 20, max: 300 },
  chest: { min: 20, max: 300 },
  arm: { min: 5, max: 100 },
  thigh: { min: 10, max: 150 },
  body_fat_pct: { min: 1, max: 75 },
};

/** `numeric(6, 2)`: el valor se redondea a centésimas al guardar. */
export const MEASUREMENT_DECIMALS = 2;

const CENTS = 10 ** MEASUREMENT_DECIMALS;

/** Una medida registrada: su id (el de la fila), el tipo, el día (`YYYY-MM-DD`, `local_date`) y el valor en la unidad del tipo. */
export type MeasurementEntry = {
  readonly id: string;
  readonly type: MeasurementType;
  readonly localDate: string;
  readonly value: number;
};

/** Los registros del más reciente al más antiguo (por día; el orden de `YYYY-MM-DD` como texto es el del calendario). */
export function sortMeasurementEntries(
  entries: readonly MeasurementEntry[],
): readonly MeasurementEntry[] {
  return [...entries].sort((a, b) =>
    a.localDate < b.localDate ? 1 : a.localDate > b.localDate ? -1 : 0,
  );
}

/** El registro de un tipo en un día, o `undefined` si ese día no tiene esa medida. */
export function measurementOn(
  entries: readonly MeasurementEntry[],
  type: MeasurementType,
  localDate: string,
): MeasurementEntry | undefined {
  return entries.find((entry) => entry.type === type && entry.localDate === localDate);
}

/** El historial con la medida de ese tipo y día puesta (sustituye la que hubiera o se añade), en el orden del historial. */
export function withMeasurement(
  entries: readonly MeasurementEntry[],
  entry: MeasurementEntry,
): readonly MeasurementEntry[] {
  return sortMeasurementEntries([
    ...entries.filter((e) => e.type !== entry.type || e.localDate !== entry.localDate),
    entry,
  ]);
}

/** El historial sin la medida de ese tipo y día. No modifica la entrada. */
export function withoutMeasurement(
  entries: readonly MeasurementEntry[],
  type: MeasurementType,
  localDate: string,
): readonly MeasurementEntry[] {
  return entries.filter((e) => e.type !== type || e.localDate !== localDate);
}

/** Valor → centésimas enteras: las restas se hacen en enteros (`81,3 − 81,1` no da `0,2000…1`). */
const toCents = (value: number) => Math.round(value * CENTS);

export type MeasurementSummary = {
  /** La medida más reciente de ese tipo, o `null` si no hay ninguna. */
  readonly latest: MeasurementEntry | null;
  /** La anterior a ella (otro día), o `null` si solo hay una. */
  readonly previous: MeasurementEntry | null;
  /** Lo que ha cambiado la última respecto a la anterior (negativo = ha bajado), o `null` sin anterior. */
  readonly change: number | null;
};

/** La última medida de un tipo, la anterior y lo que cambió entre las dos. Ignora los registros de otros tipos. */
export function summarizeMeasurement(
  entries: readonly MeasurementEntry[],
  type: MeasurementType,
): MeasurementSummary {
  const [latest, previous] = sortMeasurementEntries(entries.filter((entry) => entry.type === type));
  if (latest === undefined) {
    return { latest: null, previous: null, change: null };
  }
  if (previous === undefined) {
    return { latest, previous: null, change: null };
  }
  return {
    latest,
    previous,
    change: (toCents(latest.value) - toCents(previous.value)) / CENTS,
  };
}
