/**
 * Los alimentos de la biblioteca del profesional (T4.2). TypeScript puro.
 *
 * Los macros son POR 100 g y se llaman igual que en `features/plans/domain/nutrition` (`kcal`, `proteinG`, `carbsG`, `fatG`,
 * `fiberG`): un `Food` ya vale como alimento para `itemMacros` cuando el constructor de dietas (T4.9) lo pida.
 */
export type FoodSource = 'bedca' | 'off' | 'custom';

export type Food = {
  readonly id: string;
  readonly name: string;
  readonly brand: string | null;
  readonly kcal: number;
  readonly proteinG: number;
  readonly carbsG: number;
  readonly fatG: number;
  /** `null` = el alimento no tiene el dato (no es un cero). */
  readonly fiberG: number | null;
  readonly source: FoodSource;
  /** Es un alimento propio del profesional (y no del catálogo). */
  readonly isOwn: boolean;
};

/** Cuántos alimentos pide cada búsqueda. La RPC admite hasta 100 (migración 015); 50 llenan de sobra una pantalla con scroll. */
export const FOOD_SEARCH_LIMIT = 50;

/** Lo que espera el texto tras la última tecla antes de buscar (plan §8.1). */
export const FOOD_SEARCH_DEBOUNCE_MS = 250;

/** Los caracteres que mira la RPC del texto buscado (`left(p_query, 100)`): más allá no cuenta. */
export const FOOD_QUERY_MAX_LENGTH = 100;

/**
 * El texto buscado tal como se manda y como se guarda en la clave de la consulta: sin espacios de más (los extremos y los
 * repetidos) y con el tope de la RPC. «pollo  » y «pollo» son la misma búsqueda y comparten caché. Las tildes y las mayúsculas
 * las resuelve la base de datos.
 */
export function normalizeFoodQuery(text: string): string {
  // Se corta por caracteres (no por unidades UTF-16): un emoji en el límite no deja medio par suplente.
  return Array.from(text.replace(/\s+/g, ' ').trim())
    .slice(0, FOOD_QUERY_MAX_LENGTH)
    .join('')
    .trim();
}

/** ¿Puede haber más alimentos que los que llegaron? Si la lista llena el tope, sí: hay que afinar el texto. */
export function mayHaveMoreFoods(foods: readonly Food[]): boolean {
  return foods.length >= FOOD_SEARCH_LIMIT;
}
