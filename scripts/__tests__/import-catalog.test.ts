/// <reference types="node" />
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { gzipSync } from 'node:zlib';

import { parseOffProduct, type CatalogFood } from '../import-catalog/off';
import { chunk, DOLLAR_TAG, foodsUpsertSql, splitUnsafe } from '../import-catalog/sql';

const product = (overrides: Record<string, unknown> = {}, nutriments: object = {}) => ({
  code: '8410000000017',
  product_name: 'Yogur natural',
  brands: 'Danone,Activia',
  countries_tags: ['en:spain', 'en:france'],
  nutriments: {
    'energy-kcal_100g': 61,
    proteins_100g: 3.5,
    carbohydrates_100g: 4.7,
    fat_100g: 3.3,
    fiber_100g: 0,
    ...nutriments,
  },
  ...overrides,
});

const food = (raw: unknown): CatalogFood => {
  const result = parseOffProduct(raw);
  if (!('food' in result)) {
    throw new Error(`Se esperaba un alimento y salió «${result.skip}»`);
  }
  return result.food;
};

const skip = (raw: unknown, country?: string) => {
  const result = parseOffProduct(raw, country);
  return 'skip' in result ? result.skip : 'food';
};

describe('parseOffProduct', () => {
  it('lee un producto español con sus macros por 100 g', () => {
    expect(food(product())).toEqual({
      sourceRef: '8410000000017',
      name: 'Yogur natural',
      brand: 'Danone',
      kcal: 61,
      proteinG: 3.5,
      carbsG: 4.7,
      fatG: 3.3,
      fiberG: 0,
    });
  });

  it('prefiere el nombre en español y acepta el nombre por idioma', () => {
    expect(food(product({ product_name_es: 'Yogur', product_name: 'Yoghurt' })).name).toBe('Yogur');
    expect(food(product({ product_name: { es: 'Yogur', en: 'Yoghurt' } })).name).toBe('Yogur');
    expect(food(product({ product_name_es: '   ', product_name: 'Yoghurt' })).name).toBe('Yoghurt');
  });

  it('la marca es la primera, y sin marca es null', () => {
    expect(food(product({ brands: ' Hacendado , Otra' })).brand).toBe('Hacendado');
    expect(food(product({ brands: '' })).brand).toBeNull();
    expect(food(product({ brands: undefined })).brand).toBeNull();
    expect(food(product({ brands: 'x'.repeat(101) })).brand).toBeNull();
  });

  it('solo los productos del país pedido (España por defecto)', () => {
    expect(skip(product({ countries_tags: ['en:france'] }))).toBe('other_country');
    expect(skip(product({ countries_tags: undefined }))).toBe('other_country');
    expect(skip(product({ countries_tags: 'en:spain' }))).toBe('other_country');
    expect(skip(product({ countries_tags: ['en:france'] }), 'en:france')).toBe('food');
  });

  it('el código de barras tiene que ser de 6 a 14 dígitos', () => {
    expect(skip(product({ code: '' }))).toBe('no_code');
    expect(skip(product({ code: '12345' }))).toBe('no_code');
    expect(skip(product({ code: '123456789012345' }))).toBe('no_code');
    expect(skip(product({ code: '84100000000AB' }))).toBe('no_code');
    expect(skip(product({ code: 8410000000017 }))).toBe('no_code');
    expect(food(product({ code: ' 123456 ' })).sourceRef).toBe('123456');
  });

  it('sin nombre visible se descarta', () => {
    expect(skip(product({ product_name: '' }))).toBe('no_name');
    expect(skip(product({ product_name: undefined }))).toBe('no_name');
    expect(skip(product({ product_name: '!!!' }))).toBe('no_name');
    expect(skip(product({ product_name: 'ㅤㅤ' }))).toBe('no_name');
    expect(skip(product({ product_name: '​⠀' }))).toBe('no_name');
    expect(skip(product({ product_name: 'a'.repeat(201) }))).toBe('no_name');
  });

  it('limpia el nombre: sin caracteres de control ni dobles espacios', () => {
    expect(food(product({ product_name: '  Yogur \u0000‮natural​   0%  ' })).name).toBe(
      'Yogur natural 0%',
    );
    expect(food(product({ product_name: 'a'.repeat(200) })).name).toHaveLength(200);
  });

  it('las kcal salen de kcal, o de los kJ si no hay', () => {
    const noKcal = { 'energy-kcal_100g': undefined };
    expect(food(product({}, { ...noKcal, 'energy-kj_100g': 255.224 })).kcal).toBe(61);
    expect(food(product({}, { ...noKcal, energy_100g: 255.224 })).kcal).toBe(61);
    expect(food(product({}, { 'energy-kcal_100g': 70, 'energy-kj_100g': 255 })).kcal).toBe(70);
  });

  it('acepta números escritos como texto y redondea a dos decimales', () => {
    const result = food(product({}, { proteins_100g: '3.456', 'energy-kcal_100g': '61.004' }));
    expect(result).toMatchObject({ proteinG: 3.46, kcal: 61 });
  });

  it('también lee las columnas planas (sin `nutriments`)', () => {
    const flat = {
      code: '8410000000017',
      product_name: 'Yogur',
      countries_tags: ['en:spain'],
      'energy-kcal_100g': 61,
      proteins_100g: 3.5,
      carbohydrates_100g: 4.7,
      fat_100g: 3.3,
    };
    expect(food(flat)).toMatchObject({ kcal: 61, fiberG: null });
  });

  it('sin kcal, proteínas, hidratos o grasas se descarta; sin fibra se guarda null', () => {
    for (const key of ['energy-kcal_100g', 'proteins_100g', 'carbohydrates_100g', 'fat_100g']) {
      expect(skip(product({}, { [key]: undefined }))).toBe('nutrients_missing');
      expect(skip(product({}, { [key]: 'mucho' }))).toBe('nutrients_missing');
      expect(skip(product({}, { [key]: -1 }))).toBe('nutrients_missing');
    }
    expect(food(product({}, { fiber_100g: undefined })).fiberG).toBeNull();
  });

  it('fuera de los rangos de la base de datos se descarta', () => {
    expect(skip(product({}, { 'energy-kcal_100g': 1001 }))).toBe('out_of_range');
    expect(skip(product({}, { proteins_100g: 100.01 }))).toBe('out_of_range');
    expect(skip(product({}, { fiber_100g: 101 }))).toBe('out_of_range');
    expect(
      skip(
        product(
          {},
          { 'energy-kcal_100g': 1000, fat_100g: 100, proteins_100g: 0, carbohydrates_100g: 0 },
        ),
      ),
    ).toBe('food');
  });

  it('un macro que redondea por encima del tope también está fuera de rango', () => {
    expect(
      skip(
        product(
          {},
          { proteins_100g: 100.004, carbohydrates_100g: 0, fat_100g: 0, 'energy-kcal_100g': 400 },
        ),
      ),
    ).toBe('food');
    expect(
      skip(
        product(
          {},
          { proteins_100g: 100.005, carbohydrates_100g: 0, fat_100g: 0, 'energy-kcal_100g': 400 },
        ),
      ),
    ).toBe('out_of_range');
  });

  it('la suma de macros no puede pasar de 101 g (en centésimas, sin errores de coma flotante)', () => {
    const macros = (protein: number, carbs: number, fat: number) => ({
      proteins_100g: protein,
      carbohydrates_100g: carbs,
      fat_100g: fat,
      'energy-kcal_100g': 700,
    });
    expect(skip(product({}, macros(60, 50, 20)))).toBe('macros_sum');
    expect(skip(product({}, macros(50, 30, 21.01)))).toBe('macros_sum');
    expect(skip(product({}, macros(0.01, 65.4, 35.59)))).toBe('food');
  });

  it('descarta las kcal que no cuadran con los macros, y deja pasar las que cuadran con holgura', () => {
    expect(
      skip(
        product(
          {},
          { 'energy-kcal_100g': 900, proteins_100g: 1, carbohydrates_100g: 1, fat_100g: 1 },
        ),
      ),
    ).toBe('energy_inconsistent');
    expect(
      skip(
        product(
          {},
          { 'energy-kcal_100g': 0, proteins_100g: 20, carbohydrates_100g: 30, fat_100g: 10 },
        ),
      ),
    ).toBe('energy_inconsistent');
    // Agua con gas, sal, aceite de oliva (casi todo grasa), alcohol (más kcal de las que dicen los macros): pasan.
    expect(
      skip(
        product(
          {},
          { 'energy-kcal_100g': 0, proteins_100g: 0, carbohydrates_100g: 0, fat_100g: 0 },
        ),
      ),
    ).toBe('food');
    expect(
      skip(
        product(
          {},
          { 'energy-kcal_100g': 884, proteins_100g: 0, carbohydrates_100g: 0, fat_100g: 100 },
        ),
      ),
    ).toBe('food');
    expect(
      skip(
        product(
          {},
          { 'energy-kcal_100g': 70, proteins_100g: 0, carbohydrates_100g: 3, fat_100g: 0 },
        ),
      ),
    ).toBe('food');
  });

  it('lo que no es un objeto se descarta', () => {
    for (const raw of [null, 'texto', 42, [], undefined]) {
      expect(skip(raw)).toBe('not_json_object');
    }
  });
});

describe('foodsUpsertSql', () => {
  const one: CatalogFood = {
    sourceRef: '8410000000017',
    name: "Yogur d'Ana",
    brand: null,
    kcal: 61,
    proteinG: 3.5,
    carbsG: 4.7,
    fatG: 3.3,
    fiberG: null,
  };

  it('es un INSERT … ON CONFLICT sobre el índice parcial de (source, source_ref)', () => {
    const sql = foodsUpsertSql([one], 'off');

    expect(sql).toContain('insert into public.foods');
    expect(sql).toContain("select 'off', r.source_ref");
    expect(sql).toContain(
      'on conflict (source, source_ref) where source_ref is not null do update set',
    );
    expect(sql).toContain('is distinct from');
    expect(sql).not.toContain('archived_at');
    expect(sql.trimEnd().endsWith(';')).toBe(true);
  });

  it('lleva los datos como JSON dentro de un literal con dólares (las comillas no hace falta escaparlas)', () => {
    const sql = foodsUpsertSql([one], 'off');
    const start = sql.indexOf(DOLLAR_TAG) + DOLLAR_TAG.length;
    const json = sql.slice(start, sql.indexOf(DOLLAR_TAG, start));

    expect(JSON.parse(json)).toEqual([
      {
        source_ref: '8410000000017',
        name: "Yogur d'Ana",
        brand: null,
        kcal_100g: 61,
        protein_100g: 3.5,
        carbs_100g: 4.7,
        fat_100g: 3.3,
        fiber_100g: null,
      },
    ]);
  });

  it('un texto con la etiqueta del literal se aparta y, si llega al SQL, falla', () => {
    const evil = { ...one, name: `x ${DOLLAR_TAG}; drop table public.foods; --` };

    expect(splitUnsafe([one, evil])).toEqual({ safe: [one], unsafe: 1 });
    expect(() => foodsUpsertSql([evil], 'off')).toThrow('etiqueta');
  });

  it('la marca y el código también se comprueban', () => {
    expect(splitUnsafe([{ ...one, brand: DOLLAR_TAG }]).unsafe).toBe(1);
    expect(splitUnsafe([{ ...one, sourceRef: DOLLAR_TAG }]).unsafe).toBe(1);
  });
});

describe('chunk', () => {
  it('parte en lotes del tamaño pedido, con un último más corto', () => {
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(chunk([], 3)).toEqual([]);
    expect(chunk([1, 2], 5)).toEqual([[1, 2]]);
  });
});

describe('npm run catalog:import (de punta a punta)', () => {
  const root = path.resolve(__dirname, '../..');
  const script = path.join(root, 'scripts/import-catalog/index.ts');

  function run(args: string[]) {
    return spawnSync(
      process.execPath,
      ['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', script, ...args],
      { encoding: 'utf8', cwd: root },
    );
  }

  const lines = [
    JSON.stringify(product()),
    JSON.stringify(product({ code: '8410000000024', product_name: 'Leche', brands: 'Pascual' })),
    JSON.stringify(product({ code: '8410000000017' })), // repetido
    JSON.stringify(product({ code: '3000000000017', countries_tags: ['en:france'] })),
    JSON.stringify(product({ code: '8410000000031' }, { proteins_100g: undefined })),
    'esto no es JSON',
    '',
  ].join('\n');

  let dir: string;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'import-catalog-'));
  });

  it('lee un .jsonl, cuenta lo descartado y escribe un SQL con los alimentos válidos', () => {
    const input = path.join(dir, 'off.jsonl');
    fs.writeFileSync(input, lines);

    const result = run(['--input', input, '--out', path.join(dir, 'out')]);

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('Líneas leídas: 6');
    expect(result.stdout).toContain('Alimentos válidos: 2');
    expect(result.stdout).toContain('other_country=1');
    expect(result.stdout).toContain('nutrients_missing=1');
    expect(result.stdout).toContain('JSON no válido: 1 · códigos repetidos: 1');
    const sql = fs.readFileSync(path.join(dir, 'out', 'off-foods-0001.sql'), 'utf8');
    expect(sql).toContain('8410000000017');
    expect(sql).toContain('Leche');
    expect(sql).not.toContain('3000000000017');
  });

  it('lee también un .jsonl.gz', () => {
    const input = path.join(dir, 'off.jsonl.gz');
    fs.writeFileSync(input, gzipSync(lines));

    const result = run(['--input', input, '--out', path.join(dir, 'out')]);

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('Alimentos válidos: 2');
  });

  it('--dry-run no escribe nada y --limit corta', () => {
    const input = path.join(dir, 'off.jsonl');
    fs.writeFileSync(input, lines);

    const dry = run(['--input', input, '--out', path.join(dir, 'out'), '--dry-run']);
    expect(dry.status).toBe(0);
    expect(dry.stdout).toContain('Simulación');
    expect(fs.existsSync(path.join(dir, 'out'))).toBe(false);

    const limited = run(['--input', input, '--dry-run', '--limit', '1']);
    expect(limited.stdout).toContain('Alimentos válidos: 1');
  });

  it('con argumentos mal puestos falla con un mensaje y no escribe nada', () => {
    expect(run([]).status).toBe(1);
    expect(run([]).stderr).toContain('--input');
    expect(run(['--input', path.join(dir, 'nada.jsonl')]).status).toBe(1);
    expect(run(['--input', 'x', '--limit', '0']).stderr).toContain('--limit');
    expect(run(['--input', 'x', '--raro']).stderr).toContain('--raro');
  });
});
