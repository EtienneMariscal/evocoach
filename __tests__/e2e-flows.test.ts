/// <reference types="node" />
import fs from 'node:fs';
import path from 'node:path';

import { parseAllDocuments } from 'yaml';

import { BASE_APPLICATION_ID } from '../app.config';
import { hasTestId } from '../src/testing/test-id-source';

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
/** El lanzador del cliente de desarrollo: sus textos y sus ids son de Expo, no de evocoach, y no se buscan en i18n ni en `src`. */
const LAUNCHER_SUBFLOW = 'subflows/open-dev-client.yaml';
/** Todos los flujos que tocan pantallas de evocoach: los de entrada y los subflujos propios (todos menos el lanzador). */
const appFlows = flows.filter((flow) => flow.name !== LAUNCHER_SUBFLOW);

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
    if (
      command === 'tapOn' ||
      command === 'assertVisible' ||
      command === 'assertNotVisible' ||
      command === 'copyTextFrom'
    ) {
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
  if (Array.isArray(value)) {
    return value.flatMap(stringLeaves);
  }
  return isRecord(value) ? Object.values(value).flatMap(stringLeaves) : [];
}

/** Variables de entorno `${NOMBRE}` que usa un trozo de flujo (`${maestro.copiedText}` no cuenta: no es del entorno del flujo). */
function variablesUsedBy(value: unknown): string[] {
  return stringLeaves(value).flatMap((text) =>
    [...text.matchAll(/\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g)].flatMap((match) =>
      match[1] === undefined ? [] : [match[1]],
    ),
  );
}

function envKeysOf(flow: Flow): string[] {
  return isRecord(flow.header.env) ? Object.keys(flow.header.env) : [];
}

/** Las llamadas a otro flujo de un paso, con el `env` que pasa (`runFlow: { file, env }`). */
function callsOf(flow: Flow): { callee: Flow; passed: string[] }[] {
  return flow.steps.flatMap((step) => {
    if (!isRecord(step) || !('runFlow' in step)) {
      return [];
    }
    const argument = step.runFlow;
    const file =
      typeof argument === 'string'
        ? argument
        : isRecord(argument) && typeof argument.file === 'string'
          ? argument.file
          : null;
    const callee = flows.find(
      (candidate) =>
        file !== null && candidate.file === path.resolve(path.dirname(flow.file), file),
    );
    if (callee === undefined) {
      return [];
    }
    const passed = isRecord(argument) && isRecord(argument.env) ? Object.keys(argument.env) : [];
    return [{ callee, passed }];
  });
}

const uiTexts = listFiles(LOCALES_DIR, (file) => file.endsWith('.json')).flatMap((file) =>
  stringLeaves(JSON.parse(fs.readFileSync(file, 'utf8')) as unknown),
);

// El código de la app, sin pruebas: los `testID` están en `.tsx`, pero el valor de un hueco (`consent-${purpose}`) suele salir de
// una lista de un `.ts` del dominio (`CONSENT_PURPOSES`), así que se leen los dos. `src/testing` (el buscador de `testID` y el
// montaje de las pruebas) no es la app: sus ejemplos en comentarios darían ids que no existen por buenos.
const TESTING_DIR = path.join(ROOT, 'src', 'testing') + path.sep;
const sourceFiles = listFiles(
  path.join(ROOT, 'src'),
  (file) =>
    /\.tsx?$/.test(file) &&
    !/\.test\.tsx?$/.test(file) &&
    !file.startsWith(TESTING_DIR) &&
    !file.includes(`${path.sep}__tests__${path.sep}`),
);
const sourceText = sourceFiles.map((file) => fs.readFileSync(file, 'utf8')).join('\n');

/** Como Maestro: el selector de texto es una expresión regular que debe coincidir con TODO el texto del elemento. */
function matchesSomeText(selector: string, texts: readonly string[]): boolean {
  const pattern = new RegExp(`^(?:${selector})$`);
  return texts.some((text) => pattern.test(text));
}

describe('flujos de Maestro (e2e/)', () => {
  it('incluye el flujo de humo del acceso, el de invitar y canjear y el de crear dieta y rutina', () => {
    const names = entryFlows.map((flow) => flow.name);
    expect(names).toContain('smoke-login.yaml');
    expect(names).toContain('invite-redeem.yaml');
    expect(names).toContain('plan-builder.yaml');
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

  // Un texto con `${NOMBRE}` lo ha escrito el propio flujo (un nombre que teclea en el alta): no es un texto de la app.
  it.each(appFlows.map((flow) => [flow.name, flow] as const))(
    '%s: cada texto buscado existe en los textos de la app',
    (_name, flow) => {
      const texts = flow.steps
        .flatMap(selectorsOf)
        .filter((selector) => selector.kind === 'text')
        .map((selector) => selector.value)
        .filter((text) => !text.includes('${'));
      const missing = texts.filter((text) => !matchesSomeText(text, uiTexts));
      expect(missing).toEqual([]);
    },
  );

  it.each(appFlows.map((flow) => [flow.name, flow] as const))(
    '%s: cada id buscado es un testID del código',
    (_name, flow) => {
      const ids = flow.steps
        .flatMap(selectorsOf)
        .filter((selector) => selector.kind === 'id')
        .map((selector) => selector.value);
      expect(ids.filter((id) => !hasTestId(sourceText, id))).toEqual([]);
    },
  );

  it('los flujos de evocoach buscan textos e ids (la extracción de selectores no queda vacía)', () => {
    for (const name of ['smoke-login.yaml', 'invite-redeem.yaml', 'plan-builder.yaml']) {
      const flow = entryFlows.find((candidate) => candidate.name === name);
      const kinds = new Set(
        (flow?.steps ?? []).flatMap(selectorsOf).map((selector) => selector.kind),
      );
      expect([...kinds].sort()).toEqual(['id', 'text']);
    }
  });

  it('el id del código copiado (`copyTextFrom`) también se vigila', () => {
    const invite = entryFlows.find((flow) => flow.name === 'invite-redeem.yaml');
    const ids = (invite?.steps ?? [])
      .flatMap(selectorsOf)
      .filter((selector) => selector.kind === 'id')
      .map((selector) => selector.value);
    expect(ids).toContain('invitation-code');
    expect(
      selectorsOf({ copyTextFrom: { id: 'no-existe' } }).filter(
        (selector) => selector.kind === 'id',
      ),
    ).toEqual([{ kind: 'id', value: 'no-existe' }]);
  });

  it.each(entryFlows.map((flow) => [flow.name, flow] as const))(
    '%s: el usuario y la contraseña de su cabecera son los de la semilla local',
    (_name, flow) => {
      const env = flow.header.env;
      if (!isRecord(env)) {
        throw new Error(`${flow.name} no declara \`env\` en su cabecera.`);
      }
      const seed = fs.readFileSync(path.join(ROOT, 'supabase/seed.sql'), 'utf8');
      const emails = Object.entries(env).filter(([key]) => key.endsWith('_EMAIL'));
      const passwords = Object.entries(env).filter(([key]) => key.endsWith('PASSWORD'));
      expect(emails.length).toBeGreaterThan(0);
      expect(passwords.length).toBeGreaterThan(0);
      for (const [, email] of emails) {
        expect(seed).toContain(`'${String(email)}'`);
      }
      for (const [, password] of passwords) {
        expect(seed).toContain(`crypt('${String(password)}'`);
      }
    },
  );

  // Una variable mal escrita en un `env:` o una que falta no da error al leer el YAML: Maestro teclea el texto `${EMAIL}` tal cual.
  it.each(entryFlows.map((flow) => [flow.name, flow] as const))(
    '%s: cada variable que usa está declarada en su cabecera',
    (_name, flow) => {
      const declared = new Set(envKeysOf(flow));
      expect(variablesUsedBy(flow.steps).filter((name) => !declared.has(name))).toEqual([]);
    },
  );

  it.each(flows.map((flow) => [flow.name, flow] as const))(
    '%s: a cada subflujo le pasa las variables que ese subflujo usa',
    (_name, flow) => {
      for (const { callee, passed } of callsOf(flow)) {
        const needed = variablesUsedBy(callee.steps).filter(
          (name) => !envKeysOf(callee).includes(name),
        );
        expect(needed.filter((name) => !passed.includes(name))).toEqual([]);
      }
    },
  );

  it('el flujo de invitar y canjear usa el código después de copiarlo', () => {
    const invite = entryFlows.find((flow) => flow.name === 'invite-redeem.yaml');
    const steps = invite?.steps ?? [];
    const copied = steps.findIndex((step) => isRecord(step) && 'copyTextFrom' in step);
    const typed = steps.findIndex(
      (step) =>
        isRecord(step) &&
        typeof step.inputText === 'string' &&
        step.inputText.includes('${maestro.copiedText}'),
    );
    expect(copied).toBeGreaterThanOrEqual(0);
    expect(typed).toBeGreaterThan(copied);
  });

  it('el flujo de crear dieta y rutina usa el código después de copiarlo', () => {
    const steps = entryFlows.find((flow) => flow.name === 'plan-builder.yaml')?.steps ?? [];
    const copied = steps.findIndex((step) => isRecord(step) && 'copyTextFrom' in step);
    const typed = steps.findIndex(
      (step) =>
        isRecord(step) &&
        typeof step.inputText === 'string' &&
        step.inputText.includes('${maestro.copiedText}'),
    );
    expect(copied).toBeGreaterThanOrEqual(0);
    expect(typed).toBeGreaterThan(copied);
  });

  it('el flujo de crear dieta y rutina crea y publica un plan de cada tipo', () => {
    const steps = entryFlows.find((flow) => flow.name === 'plan-builder.yaml')?.steps ?? [];
    const ids = steps
      .flatMap(selectorsOf)
      .filter((selector) => selector.kind === 'id')
      .map((selector) => selector.value);
    expect(ids).toEqual(expect.arrayContaining(['plan-kind-diet', 'plan-kind-routine']));
    expect(ids.filter((id) => id === 'publish-plan')).toHaveLength(2);
  });

  // Cada flujo da de alta a su profesional y a su cliente (el rol se fija una vez): si dos flujos repitieran usuario, el segundo
  // fallaría en la misma base sembrada y habría que reiniciarla entre uno y otro.
  it('los flujos que dan de alta usuarios usan cada uno los suyos', () => {
    const onboarding = entryFlows.filter((flow) => flow.name !== 'smoke-login.yaml');
    const emails = onboarding.flatMap((flow) =>
      Object.entries(isRecord(flow.header.env) ? flow.header.env : {})
        .filter(([key]) => key.endsWith('_EMAIL'))
        .map(([, email]) => String(email)),
    );
    expect(onboarding.length).toBeGreaterThan(1);
    expect(new Set(emails).size).toBe(emails.length);
  });

  it('`npm run e2e` lanza todos los flujos de entrada (y no los subflujos)', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')) as {
      scripts?: Record<string, string>;
    };
    const script = pkg.scripts?.e2e ?? '';
    // `maestro test e2e` lanza los flujos de esa carpeta y no entra en `subflows/`; si no, cada flujo tiene que estar nombrado.
    const runsFolder = /\bmaestro test e2e\/?$/.test(script);
    const missing = entryFlows.filter((flow) => !runsFolder && !script.includes(flow.name));
    expect(missing.map((flow) => flow.name)).toEqual([]);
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
