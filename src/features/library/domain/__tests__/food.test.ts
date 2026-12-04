import {
  FOOD_QUERY_MAX_LENGTH,
  FOOD_SEARCH_LIMIT,
  mayHaveMoreFoods,
  normalizeFoodQuery,
  type Food,
} from '../food';

function food(id: string): Food {
  return {
    id,
    name: `Alimento ${id}`,
    brand: null,
    kcal: 10,
    proteinG: 1,
    carbsG: 1,
    fatG: 1,
    fiberG: null,
    source: 'bedca',
    isOwn: false,
  };
}

describe('normalizeFoodQuery', () => {
  it('quita los espacios de los extremos y colapsa los repetidos', () => {
    expect(normalizeFoodQuery('  pollo   pechuga \t ')).toBe('pollo pechuga');
    expect(normalizeFoodQuery('pollo\n\npechuga')).toBe('pollo pechuga');
  });

  it('un texto vacío o de solo espacios es vacío', () => {
    expect(normalizeFoodQuery('')).toBe('');
    expect(normalizeFoodQuery('   \t')).toBe('');
  });

  it('no toca las tildes ni las mayúsculas (lo resuelve la base de datos)', () => {
    expect(normalizeFoodQuery('PIÑA Plátano')).toBe('PIÑA Plátano');
  });

  it('no toca los caracteres que la base escapa (% _ \\)', () => {
    expect(normalizeFoodQuery('100% _a')).toBe('100% _a');
  });

  it('corta en el tope de la RPC y no deja un espacio al final del corte', () => {
    const long = `${'a'.repeat(FOOD_QUERY_MAX_LENGTH - 1)} bbbb`;
    const result = normalizeFoodQuery(long);
    expect(result).toBe('a'.repeat(FOOD_QUERY_MAX_LENGTH - 1));
    expect(result.length).toBeLessThanOrEqual(FOOD_QUERY_MAX_LENGTH);
    expect(normalizeFoodQuery('x'.repeat(FOOD_QUERY_MAX_LENGTH + 20))).toHaveLength(
      FOOD_QUERY_MAX_LENGTH,
    );
  });
});

describe('normalizeFoodQuery y los emojis', () => {
  it('no parte un carácter fuera del plano básico en el límite', () => {
    const result = normalizeFoodQuery(`${'a'.repeat(FOOD_QUERY_MAX_LENGTH - 1)}😀bbb`);
    expect(Array.from(result)).toHaveLength(FOOD_QUERY_MAX_LENGTH);
    expect(result.endsWith('😀')).toBe(true);
  });
});

describe('mayHaveMoreFoods', () => {
  it('con menos del tope, no hay más', () => {
    expect(mayHaveMoreFoods([])).toBe(false);
    expect(
      mayHaveMoreFoods(Array.from({ length: FOOD_SEARCH_LIMIT - 1 }, (_, i) => food(String(i)))),
    ).toBe(false);
  });

  it('con el tope lleno, puede haber más', () => {
    expect(
      mayHaveMoreFoods(Array.from({ length: FOOD_SEARCH_LIMIT }, (_, i) => food(String(i)))),
    ).toBe(true);
  });
});
