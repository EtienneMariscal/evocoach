// Los alimentos del catálogo → sentencias SQL idempotentes para `public.foods`.
//
// Se genera SQL (y no se escribe por la API) porque la carga es de la persona que administra la base de datos: se revisa el
// fichero antes de ejecutarlo, no necesita ninguna clave en el código y el índice único de `(source, source_ref)` es PARCIAL
// (`where source_ref is not null`), que PostgREST no sabe nombrar en un `upsert` pero `INSERT … ON CONFLICT … WHERE` sí.
import type { CatalogFood } from './off.ts';

/** La etiqueta del literal con dólares: el texto de los alimentos no puede contenerla (se descarta el alimento, no se escapa). */
export const DOLLAR_TAG = '$foods$';

/** La fuente de los alimentos: la columna `source` de `foods`. Hoy solo Open Food Facts; BEDCA espera la autorización de AESAN. */
export type CatalogSource = 'off';

/** Los alimentos cuyo texto cabe en el literal con dólares, y cuántos se dejan fuera por contener la etiqueta. */
export function splitUnsafe(foods: readonly CatalogFood[]): {
  safe: CatalogFood[];
  unsafe: number;
} {
  const safe = foods.filter(
    (food) => !`${food.name}${food.brand ?? ''}${food.sourceRef}`.includes(DOLLAR_TAG),
  );
  return { safe, unsafe: foods.length - safe.length };
}

const toRow = (food: CatalogFood) => ({
  source_ref: food.sourceRef,
  name: food.name,
  brand: food.brand,
  kcal_100g: food.kcal,
  protein_100g: food.proteinG,
  carbs_100g: food.carbsG,
  fat_100g: food.fatG,
  fiber_100g: food.fiberG,
});

/**
 * Un `INSERT … ON CONFLICT … DO UPDATE` de estos alimentos. Volver a ejecutarlo no duplica nada: actualiza solo los que han cambiado
 * y no toca `archived_at`. Los alimentos tienen que ser «seguros» (`splitUnsafe`).
 */
export function foodsUpsertSql(foods: readonly CatalogFood[], source: CatalogSource): string {
  const json = JSON.stringify(foods.map(toRow));
  if (json.includes(DOLLAR_TAG)) {
    throw new Error(
      'Un alimento contiene la etiqueta del literal SQL; pásalo antes por splitUnsafe.',
    );
  }
  return [
    `insert into public.foods (source, source_ref, name, brand, kcal_100g, protein_100g, carbs_100g, fat_100g, fiber_100g, locale)`,
    `select '${source}', r.source_ref, r.name, r.brand, r.kcal_100g, r.protein_100g, r.carbs_100g, r.fat_100g, r.fiber_100g, 'es-ES'`,
    `from jsonb_to_recordset(${DOLLAR_TAG}${json}${DOLLAR_TAG}::jsonb) as r(`,
    `  source_ref text, name text, brand text, kcal_100g numeric, protein_100g numeric, carbs_100g numeric, fat_100g numeric, fiber_100g numeric`,
    `)`,
    `on conflict (source, source_ref) where source_ref is not null do update set`,
    `  name = excluded.name, brand = excluded.brand, kcal_100g = excluded.kcal_100g, protein_100g = excluded.protein_100g,`,
    `  carbs_100g = excluded.carbs_100g, fat_100g = excluded.fat_100g, fiber_100g = excluded.fiber_100g`,
    `where (public.foods.name, public.foods.brand, public.foods.kcal_100g, public.foods.protein_100g, public.foods.carbs_100g,`,
    `  public.foods.fat_100g, public.foods.fiber_100g)`,
    `  is distinct from (excluded.name, excluded.brand, excluded.kcal_100g, excluded.protein_100g, excluded.carbs_100g,`,
    `  excluded.fat_100g, excluded.fiber_100g);`,
    ``,
  ].join('\n');
}

/** Parte la lista en lotes de `size` (un fichero SQL por lote: ficheros pequeños, revisables y que se pueden repetir). */
export function chunk<T>(items: readonly T[], size: number): T[][] {
  const batches: T[][] = [];
  for (let start = 0; start < items.length; start += size) {
    batches.push(items.slice(start, start + size));
  }
  return batches;
}
