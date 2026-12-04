import {
  QUANTITY_G_MAX,
  dayTotals,
  isValidQuantityG,
  itemMacros,
  mealTotals,
  sumMacros,
  type FoodPer100g,
  type Macros,
} from '../nutrition';

/** Un alimento cuyo único valor que importa es el que se pasa; el resto, a cero. */
function food(overrides: Partial<FoodPer100g> = {}): FoodPer100g {
  return { kcal: 0, proteinG: 0, carbsG: 0, fatG: 0, fiberG: null, ...overrides };
}

function macros(overrides: Partial<Macros> = {}): Macros {
  return { kcal: 0, proteinG: 0, carbsG: 0, fatG: 0, fiberG: null, ...overrides };
}

/**
 * Casos con el resultado de PostgreSQL: `round(por_100g * (cantidad::numeric(7, 2)) / 100, 2)`, la cuenta del trigger
 * `snapshot_diet_item` (T1.6). El dominio debe dar lo mismo en cada uno.
 */
const POSTGRES_CASES: readonly (readonly [per100: number, quantityG: number, expected: number])[] =
  [
    [52, 150, 78],
    [0.5, 1, 0.01],
    [0.5, 3, 0.02],
    [0.4, 1, 0],
    [33, 2.5, 0.83],
    [20.1, 50.05, 10.06],
    [99.99, 4999.99, 4999.49],
    [1000, 5000, 50000],
    [0.01, 0.01, 0],
    [100, 2.675, 2.68],
    [100, 100.456, 100.46],
    [7.35, 33.33, 2.45],
    [123.45, 67.89, 83.81],
    [0.07, 33.33, 0.02],
    [88.88, 12.5, 11.11],
    [3.33, 45, 1.5],
    [0, 200, 0],
    // Cantidades con un tercer decimal en empate: la base de datos las redondea hacia arriba ANTES de multiplicar.
    [50, 1.005, 0.51],
    [100, 1.005, 1.01],
    [100, 8.345, 8.35],
    [25, 8.345, 2.09],
    [3.33, 333.335, 11.1],
  ];

describe('itemMacros', () => {
  it.each(POSTGRES_CASES)(
    '%p por 100 g × %p g = %p (igual que PostgreSQL)',
    (per100, qty, expected) => {
      const result = itemMacros(
        food({ kcal: per100, proteinG: per100, carbsG: per100, fatG: per100, fiberG: per100 }),
        qty,
      );
      expect(result).toEqual({
        kcal: expected,
        proteinG: expected,
        carbsG: expected,
        fatG: expected,
        fiberG: expected,
      });
    },
  );

  it('calcula cada macro con su propio valor', () => {
    // Manzana: 52 kcal, 0,3 g de proteína, 13,8 g de carbohidratos, 0,2 g de grasa y 2,4 g de fibra por 100 g.
    const apple = food({ kcal: 52, proteinG: 0.3, carbsG: 13.8, fatG: 0.2, fiberG: 2.4 });
    expect(itemMacros(apple, 180)).toEqual({
      kcal: 93.6,
      proteinG: 0.54,
      carbsG: 24.84,
      fatG: 0.36,
      fiberG: 4.32,
    });
  });

  it('sin fibra en el alimento, tampoco en el ítem (no es un cero)', () => {
    expect(itemMacros(food({ kcal: 100, fiberG: null }), 50)).toEqual(
      macros({ kcal: 50, fiberG: null }),
    );
  });

  it('una fibra de cero sí cuenta como dato', () => {
    expect(itemMacros(food({ kcal: 100, fiberG: 0 }), 50)?.fiberG).toBe(0);
  });

  it('el empate cae hacia arriba, no hacia el par (0,005 → 0,01 y 0,015 → 0,02)', () => {
    expect(itemMacros(food({ kcal: 0.5 }), 1)?.kcal).toBe(0.01);
    expect(itemMacros(food({ kcal: 0.5 }), 3)?.kcal).toBe(0.02);
    expect(itemMacros(food({ kcal: 0.5 }), 5)?.kcal).toBe(0.03);
  });

  it('el empate no se pierde por el error de la coma flotante (33 × 2,5 / 100 = 0,825)', () => {
    // Con números de coma flotante, 33 * 2.5 / 100 es 0.8249999… y se redondearía a 0,82.
    expect(itemMacros(food({ kcal: 33 }), 2.5)?.kcal).toBe(0.83);
  });

  it('redondea la cantidad a la centésima antes de calcular, como la columna numeric(7, 2)', () => {
    expect(itemMacros(food({ kcal: 100 }), 2.675)?.kcal).toBe(2.68);
    expect(itemMacros(food({ kcal: 100 }), 100.456)?.kcal).toBe(100.46);
    expect(itemMacros(food({ kcal: 100 }), 100.454)?.kcal).toBe(100.45);
  });

  it('un valor minúsculo (notación científica) se redondea a cero sin romper la cuenta', () => {
    expect(itemMacros(food({ kcal: 1e-7 }), 100)?.kcal).toBe(0);
  });

  it('aguanta los máximos que admite la base de datos (1000 kcal por 100 g × 5000 g)', () => {
    const result = itemMacros(food({ kcal: 1000, proteinG: 100 }), QUANTITY_G_MAX);
    expect(result?.kcal).toBe(50000);
    expect(result?.proteinG).toBe(5000);
  });

  it('devuelve null con una cantidad que la base de datos rechazaría', () => {
    const f = food({ kcal: 100 });
    expect(itemMacros(f, 0)).toBeNull();
    expect(itemMacros(f, -5)).toBeNull();
    expect(itemMacros(f, 0.004)).toBeNull();
    expect(itemMacros(f, 5000.01)).toBeNull();
    expect(itemMacros(f, Number.NaN)).toBeNull();
    expect(itemMacros(f, Number.POSITIVE_INFINITY)).toBeNull();
  });
});

describe('isValidQuantityG', () => {
  it('acepta de 0,01 g a 5000 g, con coma o sin ella', () => {
    expect(isValidQuantityG(0.01)).toBe(true);
    expect(isValidQuantityG(72.5)).toBe(true);
    expect(isValidQuantityG(5000)).toBe(true);
  });

  it('rechaza cero, negativos, lo que se redondea a cero y lo que pasa de 5000 al redondear', () => {
    expect(isValidQuantityG(0)).toBe(false);
    expect(isValidQuantityG(-1)).toBe(false);
    expect(isValidQuantityG(0.004)).toBe(false);
    expect(isValidQuantityG(5000.004)).toBe(true);
    expect(isValidQuantityG(5000.005)).toBe(false);
  });

  it('rechaza lo que no es un número finito', () => {
    expect(isValidQuantityG(Number.NaN)).toBe(false);
    expect(isValidQuantityG(Number.POSITIVE_INFINITY)).toBe(false);
    expect(isValidQuantityG(Number.NEGATIVE_INFINITY)).toBe(false);
  });
});

describe('sumMacros', () => {
  it('sin ítems, todo a cero y la fibra sin dato', () => {
    expect(sumMacros([])).toEqual({
      kcal: 0,
      proteinG: 0,
      carbsG: 0,
      fatG: 0,
      fiberG: null,
      fiberIncomplete: false,
    });
  });

  it('suma sin el error de la coma flotante (0,1 + 0,2 es 0,3, no 0,30000000000000004)', () => {
    const total = sumMacros([macros({ kcal: 0.1 }), macros({ kcal: 0.2 })]);
    expect(total.kcal).toBe(0.3);
  });

  it('suma muchas centésimas sin arrastrar error (100 veces 0,07 es 7, en cada macro)', () => {
    // 0,07 * 100 = 7.000000000000001: sumar así cien veces ya no daría 7.
    const item = macros({ kcal: 0.07, proteinG: 0.07, carbsG: 0.07, fatG: 0.07, fiberG: 0.07 });
    const total = sumMacros(Array.from({ length: 100 }, () => item));
    expect(total).toEqual({
      kcal: 7,
      proteinG: 7,
      carbsG: 7,
      fatG: 7,
      fiberG: 7,
      fiberIncomplete: false,
    });
  });

  it('suma cada macro por separado', () => {
    const total = sumMacros([
      macros({ kcal: 93.6, proteinG: 0.54, carbsG: 24.84, fatG: 0.36, fiberG: 4.32 }),
      macros({ kcal: 120.5, proteinG: 8.25, carbsG: 1.1, fatG: 9.9, fiberG: 0.5 }),
    ]);
    expect(total).toEqual({
      kcal: 214.1,
      proteinG: 8.79,
      carbsG: 25.94,
      fatG: 10.26,
      fiberG: 4.82,
      fiberIncomplete: false,
    });
  });

  it('la fibra suma lo que se sabe y avisa si a algún ítem le falta el dato', () => {
    const total = sumMacros([
      macros({ fiberG: 3.5 }),
      macros({ fiberG: null }),
      macros({ fiberG: 1 }),
    ]);
    expect(total.fiberG).toBe(4.5);
    expect(total.fiberIncomplete).toBe(true);
  });

  it('si ningún ítem tiene fibra, la fibra no tiene dato (null, no 0) y está incompleta', () => {
    const total = sumMacros([macros({ kcal: 10 }), macros({ kcal: 20 })]);
    expect(total.fiberG).toBeNull();
    expect(total.fiberIncomplete).toBe(true);
  });

  it('un cero de fibra es un dato: el total vale 0 y está completo', () => {
    const total = sumMacros([macros({ fiberG: 0 }), macros({ fiberG: 0 })]);
    expect(total.fiberG).toBe(0);
    expect(total.fiberIncomplete).toBe(false);
  });

  it('no cambia los ítems que recibe', () => {
    const items = [macros({ kcal: 1 }), macros({ kcal: 2 })];
    const copy = structuredClone(items);
    sumMacros(items);
    expect(items).toEqual(copy);
  });
});

describe('mealTotals y dayTotals', () => {
  const breakfast = {
    items: [
      macros({ kcal: 93.6, proteinG: 0.54, carbsG: 24.84, fatG: 0.36, fiberG: 4.32 }),
      macros({ kcal: 120.5, proteinG: 8.25, carbsG: 1.1, fatG: 9.9, fiberG: 0.5 }),
    ],
  };
  const lunch = {
    items: [macros({ kcal: 500.25, proteinG: 30, carbsG: 60.5, fatG: 12.75, fiberG: 6 })],
  };
  const emptyMeal = { items: [] };

  it('el total de una comida es la suma de sus ítems', () => {
    expect(mealTotals(breakfast)).toEqual(sumMacros(breakfast.items));
    expect(mealTotals(emptyMeal).kcal).toBe(0);
  });

  it('el total de un día es la suma de todos los ítems de todas sus comidas', () => {
    const total = dayTotals({ meals: [breakfast, lunch, emptyMeal] });
    expect(total).toEqual({
      kcal: 714.35,
      proteinG: 38.79,
      carbsG: 86.44,
      fatG: 23.01,
      fiberG: 10.82,
      fiberIncomplete: false,
    });
  });

  it('un día sin comidas está a cero', () => {
    expect(dayTotals({ meals: [] })).toEqual(sumMacros([]));
  });

  it('la fibra de un día está incompleta si falta en un ítem de cualquier comida', () => {
    const noFiber = { items: [macros({ kcal: 50, fiberG: null })] };
    const total = dayTotals({ meals: [breakfast, noFiber] });
    expect(total.fiberG).toBe(4.82);
    expect(total.fiberIncomplete).toBe(true);
  });

  it('acepta ítems con más campos que los macros (los de la pantalla)', () => {
    const screenItem = { id: 'a', foodName: 'Manzana', quantityG: 180, ...macros({ kcal: 93.6 }) };
    expect(mealTotals({ items: [screenItem] }).kcal).toBe(93.6);
  });
});
