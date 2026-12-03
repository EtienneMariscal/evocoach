/// <reference types="node" />
import fs from 'node:fs';
import path from 'node:path';

import { parseAllDocuments } from 'yaml';

import { BASE_APPLICATION_ID } from '../app.config';

/**
 * Los flujos de Maestro (`e2e/`, ADR 0025) no se ejecutan en CI todavía: hacen falta un móvil o un emulador. Esta prueba
 * vigila lo que SÍ se puede comprobar sin ellos y que es lo que se rompe en silencio: que los textos, los `testID` y las
 * credenciales de los flujos sigan existiendo en el código, en los textos de i18n y en la semilla.
 */

const ROOT = path.resolve(__dirname, '..');
const E2E_DIR = path.join(ROOT, 'e2e');
const SUBFLOWS_DIR = path.join(E2E_DIR, 'subflows');
const LOCALES_DIR = path.join(ROOT, 'src/core/i18n/locales/es');

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function listFiles(dir: string, accept: (file: string) => boolean): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      return listFiles(full, accept);
    }
    return accept(full) ? [full] : [];
  });
}

type Flow = { file: string; name: string; header: Record<string, unknown>; steps: unknown[] };

function loadFlow(file: string): Flow {
  const documents = parseAllDocuments(fs.readFileSync(file, 'utf8'));
  const problems = documents.flatMap((document) => document.errors.map((error) => error.message));
  if (problems.length > 0) {
    throw new Error(`${file}: YAML no válido (${problems.join('; ')})`);
  }
  const [header, steps] = documents.map((document) => document.toJS() as unknown);
  if (documents.length !== 2 || !isRecord(header) || !Array.isArray(steps)) {
    throw new Error(`${file}: falta la cabecera (appId) o la lista de pasos tras «---».`);
  }
  return { file, name: path.relative(E2E_DIR, file).replaceAll('\\', '/'), header, steps };
}

const flows = listFiles(E2E_DIR, (file) => file.endsWith('.yaml')).map(loadFlow);
/** Los flujos que se lanzan con `maestro test`; los de `subflows/` solo los llaman estos. */
const entryFlows = flows.filter((flow) => !flow.file.startsWith(SUBFLOWS_DIR + path.sep));

type Selector = { kind: 'text' | 'id'; value: string };

function selectorOf(value: unknown): Selector[] {
  if (typeof value === 'string') {
    return [{ kind: 'text', value }];
  }
  if (!isRecord(value)) {
    return [];
  }
  const found: Selector[] = [];
  if (typeof value.text === 'string') {
    found.push({ kind: 'text', value: value.text });
  }
  if (typeof value.id === 'string') {
    found.push({ kind: 'id', value: value.id });
  }
  return found;
}

/** Textos e ids que un paso busca en pantalla. Lo que va tras `when:` es una condición, no una comprobación de evocoach. */
function selectorsOf(step: unknown): Selector[] {
  if (!isRecord(step)) {
    return [];
  }
  return Object.entries(step).flatMap(([command, argument]) => {
    if (command === 'tapOn' || command === 'assertVisible' || command === 'assertNotVisible') {
      return selectorOf(argument);
    }
    if (command === 'extendedWaitUntil' && isRecord(argument)) {
      return [...selectorOf(argument.visible), ...selectorOf(argument.notVisible)];
    }
    if (command === 'runFlow' && isRecord(argument) && Array.isArray(argument.commands)) {
      return argument.commands.flatMap(selectorsOf);
    }
    return [];
  });
}

/** Rutas de los flujos que un paso llama (`runFlow: fichero.yaml` o `runFlow: { file: … }`). */
function calledFilesOf(step: unknown): string[] {
  if (!isRecord(step) || !('runFlow' in step)) {
    return [];
  }
  const argument = step.runFlow;
  if (typeof argument === 'string') {
    return [argument];
  }
  return isRecord(argument) && typeof argument.file === 'string' ? [argument.file] : [];
}

function stringLeaves(value: unknown): string[] {
  if (typeof value === 'string') {
    return [value];
  }
  return isRecord(value) ? Object.values(value).flatMap(stringLeaves) : [];
}

const uiTexts = listFiles(LOCALES_DIR, (file) => file.endsWith('.json')).flatMap((file) =>
  stringLeaves(JSON.parse(fs.readFileSync(file, 'utf8')) as unknown),
);

const sourceFiles = listFiles(
  path.join(ROOT, 'src'),
  (file) => file.endsWith('.tsx') && !file.includes(`${path.sep}__tests__${path.sep}`),
);
const sourceText = sourceFiles.map((file) => fs.readFileSync(file, 'utf8')).join('\n');

/** Como Maestro: el selector de texto es una expresión regular que debe coincidir con TODO el texto del elemento. */
function matchesSomeText(selector: string, texts: readonly string[]): boolean {
  const pattern = new RegExp(`^(?:${selector})$`);
  return texts.some((text) => pattern.test(text));
}

const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Las partes fijas de una plantilla, separadas por sus `${…}` (que pueden llevar llaves dentro: `${fn({ a: 1 })}`). */
function fixedPartsOf(template: string): string[] {
  const parts: string[] = [];
  let current = '';
  let depth = 0;
  for (let index = 0; index < template.length; index += 1) {
    const char = template.charAt(index);
    if (depth === 0 && char === '$' && template.charAt(index + 1) === '{') {
      parts.push(current);
      current = '';
      depth = 1;
      index += 1;
    } else if (depth === 0) {
      current += char;
    } else if (char === '{') {
      depth += 1;
    } else if (char === '}') {
      depth -= 1;
    }
  }
  parts.push(current);
  return parts;
}

/** El contenido de cada `testID={`…`}` de `source`; un `${…}` puede llevar dentro otra plantilla con sus propias comillas. */
function templateTestIds(source: string): string[] {
  const opening = 'testID={`';
  const templates: string[] = [];
  let from = source.indexOf(opening);
  while (from !== -1) {
    const start = from + opening.length;
    let depth = 0;
    let end = start;
    while (end < source.length && !(depth === 0 && source.charAt(end) === '`')) {
      const char = source.charAt(end);
      if (depth === 0 && char === '$' && source.charAt(end + 1) === '{') {
        depth = 1;
        end += 1;
      } else if (depth > 0 && char === '{') {
        depth += 1;
      } else if (depth > 0 && char === '}') {
        depth -= 1;
      }
      end += 1;
    }
    if (source.charAt(end + 1) === '}') {
      templates.push(source.slice(start, end));
    }
    from = source.indexOf(opening, end);
  }
  return templates;
}

/**
 * Si `source` declara un `testID` con ese `id`: literal (`"x"`, `'x'`, `{'x'}`) o plantilla (`{`consent-${purpose}`}`).
 * Una plantilla sin texto fijo (`{`${id}`}`) no cuenta: casaría con todos los ids. Con VARIOS huecos basta con la parte fija.
 * Con UN solo hueco, su valor tiene que ser un número (un índice: `fila-0`) o aparecer entre comillas en algún sitio de
 * `source` (`'terms'`): así `consent-termz` no vale. Es una comprobación aproximada: busca en todo `source`, no en el fichero
 * del `testID`. Las plantillas pueden llevar otra plantilla dentro de un `${…}`.
 */
function hasTestId(source: string, id: string): boolean {
  if (
    [`testID="${id}"`, `testID='${id}'`, `testID={'${id}'}`].some((form) => source.includes(form))
  ) {
    return true;
  }
  return templateTestIds(source).some((template) => {
    const fixed = fixedPartsOf(template);
    if (fixed.every((part) => part === '')) {
      return false;
    }
    const match = new RegExp(`^${fixed.map(escapeRegExp).join('(.+)')}$`).exec(id);
    if (match === null) {
      return false;
    }
    const [, hole = ''] = match;
    return (
      fixed.length !== 2 ||
      /^\d+$/.test(hole) ||
      source.includes(`'${hole}'`) ||
      source.includes(`"${hole}"`)
    );
  });
}

describe('flujos de Maestro (e2e/)', () => {
  it('incluye el flujo de humo del acceso', () => {
    expect(entryFlows.map((flow) => flow.name)).toContain('smoke-login.yaml');
  });

  it.each(flows.map((flow) => [flow.name, flow] as const))(
    '%s: usa el appId de la variante development',
    (_name, flow) => {
      expect(flow.header.appId).toBe(`${BASE_APPLICATION_ID}.dev`);
    },
  );

  it.each(flows.map((flow) => [flow.name, flow] as const))(
    '%s: los flujos a los que llama existen',
    (_name, flow) => {
      const called = flow.steps.flatMap(calledFilesOf);
      for (const relative of called) {
        expect(fs.existsSync(path.resolve(path.dirname(flow.file), relative))).toBe(true);
      }
    },
  );

  it.each(entryFlows.map((flow) => [flow.name, flow] as const))(
    '%s: cada texto buscado existe en los textos de la app',
    (_name, flow) => {
      const texts = flow.steps
        .flatMap(selectorsOf)
        .filter((selector) => selector.kind === 'text')
        .map((selector) => selector.value);
      const missing = texts.filter((text) => !matchesSomeText(text, uiTexts));
      expect(missing).toEqual([]);
    },
  );

  it.each(entryFlows.map((flow) => [flow.name, flow] as const))(
    '%s: cada id buscado es un testID del código',
    (_name, flow) => {
      const ids = flow.steps
        .flatMap(selectorsOf)
        .filter((selector) => selector.kind === 'id')
        .map((selector) => selector.value);
      expect(ids.filter((id) => !hasTestId(sourceText, id))).toEqual([]);
    },
  );

  it('el flujo de humo busca textos e ids (la extracción de selectores no queda vacía)', () => {
    const smoke = entryFlows.find((flow) => flow.name === 'smoke-login.yaml');
    const kinds = new Set(
      (smoke?.steps ?? []).flatMap(selectorsOf).map((selector) => selector.kind),
    );
    expect([...kinds].sort()).toEqual(['id', 'text']);
  });

  it('el usuario y la contraseña de smoke-login.yaml son los de la semilla local', () => {
    const smoke = entryFlows.find((flow) => flow.name === 'smoke-login.yaml');
    const env = smoke?.header.env;
    if (!isRecord(env)) {
      throw new Error('smoke-login.yaml no declara `env` en su cabecera.');
    }
    const seed = fs.readFileSync(path.join(ROOT, 'supabase/seed.sql'), 'utf8');
    expect(seed).toContain(`'${String(env.E2E_EMAIL)}'`);
    expect(seed).toContain(`crypt('${String(env.E2E_PASSWORD)}'`);
  });
});

describe('búsqueda de un testID en el código', () => {
  it('reconoce las tres formas literales', () => {
    expect(hasTestId('<A testID="x1" />', 'x1')).toBe(true);
    expect(hasTestId("<A testID='x2' />", 'x2')).toBe(true);
    expect(hasTestId("<A testID={'x3'} />", 'x3')).toBe(true);
    expect(hasTestId('<A testID="x1" />', 'x')).toBe(false);
  });

  it('reconoce un testID de plantilla con su parte fija y no otro id', () => {
    const source = "const PURPOSES = ['terms']; <A testID={`consent-${purpose}`} />";
    expect(hasTestId(source, 'consent-terms')).toBe(true);
    expect(hasTestId(source, 'consent-')).toBe(false);
    expect(hasTestId(source, 'row-1')).toBe(false);
  });

  it('el valor del hueco tiene que existir entre comillas en el código: una errata no vale', () => {
    const source = "const PURPOSES = ['terms']; <A testID={`consent-${purpose}`} />";
    expect(hasTestId(source, 'consent-termz')).toBe(false);
    expect(hasTestId(`const P = "terms"; <A testID={\`consent-\${p}\`} />`, 'consent-terms')).toBe(
      true,
    );
  });

  it('un hueco numérico (un índice) vale aunque no aparezca entre comillas', () => {
    const source = '<A testID={`client-row-${index}`} />';
    expect(hasTestId(source, 'client-row-0')).toBe(true);
    expect(hasTestId(source, 'client-row-x')).toBe(false);
  });

  it('una plantilla dentro de un hueco no corta la captura', () => {
    const source = "<A testID={`row-${a ? `x-${b}` : 'y'}`} /><B testID={`otro-${c}`} />";
    expect(hasTestId(source, 'row-7')).toBe(true);
    expect(hasTestId(source, 'fila-7')).toBe(false);
    expect(hasTestId(source, 'otro-3')).toBe(true);
  });

  it('una plantilla que se transforma (`.toLowerCase()`) no es un id fijo y no se acepta', () => {
    expect(hasTestId('<A testID={`row-${a}`.toLowerCase()} />', 'row-7')).toBe(false);
  });

  it('un hueco con llaves dentro no rompe la plantilla', () => {
    const source = "const K = ['uno']; <A testID={`row-${items.find((i) => ({ a: i }))?.key}`} />";
    expect(hasTestId(source, 'row-uno')).toBe(true);
    expect(hasTestId(source, 'row-dos')).toBe(false);
  });

  it('con varios huecos basta con la parte fija', () => {
    expect(hasTestId('<A testID={`row-${a}-${b}`} />', 'row-1-2')).toBe(true);
    expect(hasTestId('<A testID={`row-${a}-${b}`} />', 'fila-1-2')).toBe(false);
    expect(hasTestId('<A testID={`row-${a}-${b}`} />', 'row--')).toBe(false);
  });

  it('una plantilla sin texto fijo no hace que cualquier id valga', () => {
    expect(hasTestId('<A testID={`${id}`} />', 'cualquier-cosa')).toBe(false);
  });

  it('los signos de la parte fija no son una expresión regular', () => {
    const source = "const X = '1'; <A testID={`a.b-${id}`} />";
    expect(hasTestId(source, 'a.b-1')).toBe(true);
    expect(hasTestId(source, 'axb-1')).toBe(false);
  });
});

describe('coincidencia de textos como en Maestro', () => {
  it('un `?` sin escapar es un cuantificador y no coincide con el signo', () => {
    expect(matchesSomeText('¿Cómo vas a usar evocoach?', ['¿Cómo vas a usar evocoach?'])).toBe(
      false,
    );
    expect(matchesSomeText('¿Cómo vas a usar evocoach\\?', ['¿Cómo vas a usar evocoach?'])).toBe(
      true,
    );
  });

  it('exige que coincida el texto entero, no un trozo', () => {
    expect(matchesSomeText('Inicia', ['Inicia sesión'])).toBe(false);
    expect(matchesSomeText('Inicia.*', ['Inicia sesión'])).toBe(true);
  });
});
