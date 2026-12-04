// Un producto de Open Food Facts (una línea de su volcado JSONL) → un alimento del catálogo, o el motivo por el que se descarta.
//
// El catálogo es el de «productos con etiqueta» que vende España: la base de datos solo guarda lo que la tabla `foods` admite
// (nombre, marca, kcal y macros por 100 g) y descarta lo dudoso en lugar de arreglarlo. Las reglas repiten las restricciones de la
// migración 004 (`foods_*`) para que un solo alimento malo no aborte todo un lote al ejecutar el SQL.

/** Un alimento listo para insertar en `foods` con `source = 'off'`. */
export type CatalogFood = {
  /** El código de barras: la clave de la carga idempotente `(source, source_ref)`. */
  readonly sourceRef: string;
  readonly name: string;
  readonly brand: string | null;
  readonly kcal: number;
  readonly proteinG: number;
  readonly carbsG: number;
  readonly fatG: number;
  readonly fiberG: number | null;
};

export const SKIP_REASONS = [
  'not_json_object',
  'other_country',
  'no_code',
  'no_name',
  'nutrients_missing',
  'out_of_range',
  'macros_sum',
  'energy_inconsistent',
] as const;
export type SkipReason = (typeof SKIP_REASONS)[number];

export type ParseResult = { readonly food: CatalogFood } | { readonly skip: SkipReason };

const NAME_MAX = 200;
const BRAND_MAX = 100;
const KCAL_MAX = 1000;
const MACRO_MAX = 100;
const FIBER_MAX = 100;
/** `foods_macros_sum_plausible`: en centésimas de gramo. */
const MACROS_SUM_MAX_CENTS = 101 * 100;
const KJ_PER_KCAL = 4.184;
/** Código de barras: de 6 a 14 dígitos (EAN-8, UPC, EAN-13, GTIN-14) y nada más. */
const CODE = /^\d{6,14}$/;
/** Las que la base de datos no cuenta como texto visible aunque Unicode las llame letras (relleno hangul, braille en blanco). */
const FILLERS = /[ᅟᅠㅤﾠ⠀]/gu;
/** Control, formato (incluye los de dirección y de ancho cero), separadores de línea y de párrafo. */
const UNWANTED = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu;

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Texto limpio (sin control ni formato, espacios colapsados), o `null` si no queda nada visible o no cabe en `max` caracteres. */
function cleanText(value: unknown, max: number): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const text = value.replace(UNWANTED, ' ').replace(/\s+/gu, ' ').trim();
  if (text === '' || [...text].length > max) {
    return null;
  }
  return /[\p{L}\p{N}]/u.test(text.replace(FILLERS, '')) ? text : null;
}

/** Un número de `nutriments` (OFF lo guarda a veces como texto): finito y no negativo, o `null`. */
function nutrient(nutriments: Json, key: string): number | null {
  const raw = nutriments[key];
  const value = typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : raw;
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
}

/** Dos decimales, como `numeric(_, 2)`. */
const round2 = (value: number) => Math.round(value * 100) / 100;
const cents = (value: number) => Math.round(value * 100);

function productName(product: Json): string | null {
  // El nombre en español primero; si no, el genérico (que puede venir como texto o, en otros volcados, como mapa por idioma).
  const generic = product['product_name'];
  const byLanguage = isObject(generic) ? (generic['es'] ?? generic['main']) : generic;
  return cleanText(product['product_name_es'], NAME_MAX) ?? cleanText(byLanguage, NAME_MAX);
}

/** De «Danone,Activia» se queda con la primera marca. */
function productBrand(product: Json): string | null {
  const raw = product['brands'];
  const first = typeof raw === 'string' ? (raw.split(',')[0] ?? '') : '';
  return cleanText(first, BRAND_MAX);
}

/** ¿Se vende en `country` (etiqueta de OFF, p. ej. `en:spain`)? Sin la lista, no se puede afirmar y se descarta. */
function soldIn(product: Json, country: string): boolean {
  const tags = product['countries_tags'];
  return Array.isArray(tags) && tags.includes(country);
}

/**
 * Tolerancia de la comprobación de energía: las kcal de la etiqueta tienen que cuadrar, con holgura, con 4·P + 4·C + 9·G (la fibra,
 * el alcohol y los polioles las desvían, y los errores de tecleo de OFF las disparan). Se usa para descartar disparates, no para
 * validar.
 */
function energyIsPlausible(kcal: number, proteinG: number, carbsG: number, fatG: number): boolean {
  const computed = 4 * proteinG + 4 * carbsG + 9 * fatG;
  return kcal >= 0.6 * computed - 30 && kcal <= 1.6 * computed + 60;
}

/** Lee un producto del volcado de OFF. `country` es la etiqueta de país que se exige (por defecto España). */
export function parseOffProduct(raw: unknown, country = 'en:spain'): ParseResult {
  if (!isObject(raw)) {
    return { skip: 'not_json_object' };
  }
  if (!soldIn(raw, country)) {
    return { skip: 'other_country' };
  }
  const code = typeof raw['code'] === 'string' ? raw['code'].trim() : '';
  if (!CODE.test(code)) {
    return { skip: 'no_code' };
  }
  const name = productName(raw);
  if (name === null) {
    return { skip: 'no_name' };
  }
  const nutriments = isObject(raw['nutriments']) ? raw['nutriments'] : raw;
  const kcalDirect = nutrient(nutriments, 'energy-kcal_100g');
  const kj = nutrient(nutriments, 'energy-kj_100g') ?? nutrient(nutriments, 'energy_100g');
  const kcalRaw = kcalDirect ?? (kj === null ? null : kj / KJ_PER_KCAL);
  const proteinRaw = nutrient(nutriments, 'proteins_100g');
  const carbsRaw = nutrient(nutriments, 'carbohydrates_100g');
  const fatRaw = nutrient(nutriments, 'fat_100g');
  if (kcalRaw === null || proteinRaw === null || carbsRaw === null || fatRaw === null) {
    return { skip: 'nutrients_missing' };
  }
  const fiberRaw = nutrient(nutriments, 'fiber_100g');
  const kcal = round2(kcalRaw);
  const proteinG = round2(proteinRaw);
  const carbsG = round2(carbsRaw);
  const fatG = round2(fatRaw);
  const fiberG = fiberRaw === null ? null : round2(fiberRaw);
  if (
    kcal > KCAL_MAX ||
    proteinG > MACRO_MAX ||
    carbsG > MACRO_MAX ||
    fatG > MACRO_MAX ||
    (fiberG !== null && fiberG > FIBER_MAX)
  ) {
    return { skip: 'out_of_range' };
  }
  if (cents(proteinG) + cents(carbsG) + cents(fatG) > MACROS_SUM_MAX_CENTS) {
    return { skip: 'macros_sum' };
  }
  if (!energyIsPlausible(kcal, proteinG, carbsG, fatG)) {
    return { skip: 'energy_inconsistent' };
  }
  return {
    food: { sourceRef: code, name, brand: productBrand(raw), kcal, proteinG, carbsG, fatG, fiberG },
  };
}
