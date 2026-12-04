/// <reference types="node" />
// Convierte un volcado de Open Food Facts (JSONL, opcionalmente .gz) en ficheros SQL idempotentes con el subconjunto español para
// `public.foods` (T4.4, ADR 0031). NO se conecta a ninguna base de datos ni descarga nada: lee un fichero que ya tienes y escribe
// ficheros que revisas y ejecutas tú.
//
//   npm run catalog:import -- --input openfoodfacts-products.jsonl.gz --out catalog-out [--limit 5000] [--dry-run]
//
// Después, contra la base LOCAL (la de por defecto):   npx supabase db query -f catalog-out/off-foods-0001.sql
// Contra staging hace falta permiso expreso (CLAUDE.md): `--linked` solo con el proyecto de staging.
import { createReadStream, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { createGunzip } from 'node:zlib';

import { parseOffProduct, SKIP_REASONS, type CatalogFood, type SkipReason } from './off.ts';
import { chunk, foodsUpsertSql, splitUnsafe } from './sql.ts';

const BATCH_SIZE = 1000;

type Options = {
  input: string;
  out: string;
  limit: number | null;
  dryRun: boolean;
  country: string;
};

function parseArgs(argv: readonly string[]): Options {
  const options: Options = {
    input: '',
    out: 'catalog-out',
    limit: null,
    dryRun: false,
    country: 'en:spain',
  };
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index];
    const value = argv[index + 1];
    if (flag === '--dry-run') {
      options.dryRun = true;
    } else if (flag === '--input' && value !== undefined) {
      options.input = value;
      index += 1;
    } else if (flag === '--out' && value !== undefined) {
      options.out = value;
      index += 1;
    } else if (flag === '--country' && value !== undefined) {
      options.country = value;
      index += 1;
    } else if (flag === '--limit' && value !== undefined) {
      options.limit = Number.parseInt(value, 10);
      index += 1;
    } else {
      throw new Error(`Argumento no válido: ${String(flag)}`);
    }
  }
  if (options.input === '') {
    throw new Error('Falta --input <volcado.jsonl[.gz]>');
  }
  if (options.limit !== null && !(options.limit > 0)) {
    throw new Error('--limit tiene que ser un número mayor que 0');
  }
  return options;
}

async function* lines(path: string): AsyncGenerator<string> {
  const file = createReadStream(path);
  const source = path.endsWith('.gz') ? file.pipe(createGunzip()) : file;
  for await (const line of createInterface({ input: source, crlfDelay: Infinity })) {
    yield line;
  }
}

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));
  const skipped = Object.fromEntries(SKIP_REASONS.map((reason) => [reason, 0])) as Record<
    SkipReason,
    number
  >;
  const foods: CatalogFood[] = [];
  const seen = new Set<string>();
  let read = 0;
  let duplicates = 0;
  let badJson = 0;

  for await (const line of lines(options.input)) {
    if (line.trim() === '') {
      continue;
    }
    read += 1;
    let raw: unknown;
    try {
      raw = JSON.parse(line);
    } catch {
      badJson += 1;
      continue;
    }
    const result = parseOffProduct(raw, options.country);
    if ('skip' in result) {
      skipped[result.skip] += 1;
    } else if (seen.has(result.food.sourceRef)) {
      duplicates += 1;
    } else {
      seen.add(result.food.sourceRef);
      foods.push(result.food);
      if (options.limit !== null && foods.length >= options.limit) {
        break;
      }
    }
  }

  const { safe, unsafe } = splitUnsafe(foods);
  const batches = chunk(safe, BATCH_SIZE);
  if (!options.dryRun) {
    mkdirSync(options.out, { recursive: true });
    batches.forEach((batch, index) => {
      const name = `off-foods-${String(index + 1).padStart(4, '0')}.sql`;
      writeFileSync(join(options.out, name), foodsUpsertSql(batch, 'off'), 'utf8');
    });
  }

  const report = [
    `Líneas leídas: ${read}`,
    `Alimentos válidos: ${safe.length} (en ${batches.length} fichero(s) de hasta ${BATCH_SIZE})`,
    `Descartados: ${
      Object.entries(skipped)
        .filter(([, count]) => count > 0)
        .map(([reason, count]) => `${reason}=${count}`)
        .join(', ') || 'ninguno'
    }`,
    `JSON no válido: ${badJson} · códigos repetidos: ${duplicates} · con texto no seguro: ${unsafe}`,
    options.dryRun ? 'Simulación: no se ha escrito nada.' : `SQL escrito en ${options.out}`,
  ];
  process.stdout.write(`${report.join('\n')}\n`);
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
});
