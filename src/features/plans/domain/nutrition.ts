/**
 * Macros y kcal de las dietas (T4.1, plan §4.3 y §13). TypeScript puro.
 *
 * El trigger `snapshot_diet_item` de la base de datos (migración 005) copia en cada ítem de dieta los macros del alimento para
 * la cantidad elegida: `round(valor_por_100g * cantidad / 100, 2)`, con la cantidad ya redondeada a la columna `numeric(7, 2)`.
 * Este módulo hace la MISMA cuenta en la app, para que los totales en vivo del constructor (T4.9) coincidan, al céntimo, con los
 * que luego guarda la base. Por eso no usa decimales de coma flotante: todo se calcula en centésimas ENTERAS.
 *
 *  - Los empates caen hacia arriba (0,005 → 0,01), como el `round` de `numeric` de PostgreSQL. Los valores son siempre ≥ 0.
 *  - Los totales de comida y de día suman los ítems, que ya vienen a 2 decimales: la suma es exacta (sin 0,1 + 0,2 = 0,30000000000000004).
 *  - La fibra es opcional (`null` = sin dato, que no es lo mismo que 0): el total suma la que se sabe y avisa de que está incompleta.
 */

/** Los macros de una cantidad de alimento (un ítem, una comida o un día). Gramos y kcal; la fibra es opcional. */
export type Macros = {
  readonly kcal: number;
  readonly proteinG: number;
  readonly carbsG: number;
  readonly fatG: number;
  /** `null` = el alimento no tiene el dato (no es un cero). */
  readonly fiberG: number | null;
};

/** Lo que el catálogo guarda de un alimento: los mismos campos que `Macros`, por cada 100 g. */
export type FoodPer100g = Macros;

/** Macros sumados. `fiberG` es la fibra de los ítems que la tienen (`null` si ninguno); `fiberIncomplete`, que a alguno le falta. */
export type MacroTotals = Macros & { readonly fiberIncomplete: boolean };

/** Una comida: lo único que se le pide es que tenga ítems con macros (los de la pantalla traen además nombre, cantidad…). */
export type MealItems = { readonly items: readonly Macros[] };

/** Un día: sus comidas. */
export type DayMeals = { readonly meals: readonly MealItems[] };

/** La cantidad máxima de un ítem, en gramos (la comprobación `diet_meal_items_quantity_range` de la base de datos). */
export const QUANTITY_G_MAX = 5000;

const CENTS = 100;
/**
 * Con el valor por 100 g (a) y la cantidad (q), los dos en centésimas, el resultado en unidades es (a / 100) · (q / 100) / 100 y,
 * en centésimas, a · q / 10 000.
 */
const PRODUCT_DIVISOR = 10_000;

/**
 * Un número con decimales → centésimas enteras, redondeando el empate hacia arriba, como una columna `numeric(_, 2)`.
 * Mueve la coma sobre el TEXTO decimal (`1.005` → `1.005e2` = 100,5) en vez de multiplicar: `1.005 * 100` da 100.49999999999999
 * y perdería el empate. Un número tan pequeño que JavaScript lo escribe con exponente (< 1e-6) se redondea a cero.
 */
export function toCents(value: number): number {
  const text = String(value);
  return Math.round(text.includes('e') ? value * CENTS : Number(`${text}e2`));
}

/** `numerator / divisor` redondeado a entero con el empate hacia arriba, sin pasar por una división inexacta. Enteros ≥ 0. */
function divideRoundingHalfUp(numerator: number, divisor: number): number {
  const shifted = numerator + divisor / 2;
  return (shifted - (shifted % divisor)) / divisor;
}

/**
 * ¿Admite la base de datos esta cantidad en gramos? De 0,01 a 5000 (`quantity_g > 0 and <= 5000` sobre `numeric(7, 2)`, es decir,
 * una vez redondeada a la centésima). Para validar el campo antes de calcular nada.
 */
export function isValidQuantityG(quantityG: number): boolean {
  if (!Number.isFinite(quantityG)) {
    return false;
  }
  const cents = toCents(quantityG);
  return cents >= 1 && cents <= QUANTITY_G_MAX * CENTS;
}

function scaleToCents(per100g: number, quantityCents: number): number {
  return divideRoundingHalfUp(toCents(per100g) * quantityCents, PRODUCT_DIVISOR);
}

/**
 * Los macros de `quantityG` gramos de un alimento: lo mismo que calcula el trigger de la base de datos. La cantidad se redondea
 * a la centésima antes de multiplicar, como la columna `numeric(7, 2)`. `null` si la cantidad no la admite la base de datos
 * (ver `isValidQuantityG`): quien llama decide qué enseñar mientras la persona sigue escribiendo.
 */
export function itemMacros(food: FoodPer100g, quantityG: number): Macros | null {
  if (!isValidQuantityG(quantityG)) {
    return null;
  }
  const quantityCents = toCents(quantityG);
  return {
    kcal: scaleToCents(food.kcal, quantityCents) / CENTS,
    proteinG: scaleToCents(food.proteinG, quantityCents) / CENTS,
    carbsG: scaleToCents(food.carbsG, quantityCents) / CENTS,
    fatG: scaleToCents(food.fatG, quantityCents) / CENTS,
    fiberG: food.fiberG === null ? null : scaleToCents(food.fiberG, quantityCents) / CENTS,
  };
}

/** Suma los macros de unos ítems (cada uno a 2 decimales, como los guarda la base de datos) sin error de coma flotante. */
export function sumMacros(items: readonly Macros[]): MacroTotals {
  let kcal = 0;
  let proteinG = 0;
  let carbsG = 0;
  let fatG = 0;
  let fiberG: number | null = null;
  let fiberIncomplete = false;
  for (const item of items) {
    kcal += toCents(item.kcal);
    proteinG += toCents(item.proteinG);
    carbsG += toCents(item.carbsG);
    fatG += toCents(item.fatG);
    if (item.fiberG === null) {
      fiberIncomplete = true;
    } else {
      fiberG = (fiberG ?? 0) + toCents(item.fiberG);
    }
  }
  return {
    kcal: kcal / CENTS,
    proteinG: proteinG / CENTS,
    carbsG: carbsG / CENTS,
    fatG: fatG / CENTS,
    fiberG: fiberG === null ? null : fiberG / CENTS,
    fiberIncomplete,
  };
}

/** El total de una comida: la suma de sus ítems. */
export function mealTotals(meal: MealItems): MacroTotals {
  return sumMacros(meal.items);
}

/** El total de un día: la suma de todos los ítems de todas sus comidas (no la de totales ya redondeados). */
export function dayTotals(day: DayMeals): MacroTotals {
  return sumMacros(day.meals.flatMap((meal) => meal.items));
}
