/// <reference types="node" />
import fs from 'node:fs';
import path from 'node:path';

import { parse, parseAllDocuments } from 'yaml';

import { BASE_APPLICATION_ID } from '../app.config';
import { parseEnv } from '../src/core/config/env';
import { hasTestId } from '../src/testing/test-id-source';

/**
 * Los flujos de Maestro (`e2e/`, ADR 0025) corren cada noche en un emulador (`.github/workflows/e2e.yml`, ADR 0098). Esta prueba avisa antes, en
 * cada PR y sin emulador, de lo que los rompe en silencio: que los textos, los `testID` y las credenciales de los flujos sigan existiendo en
 * el código, en los textos de i18n y en la semilla.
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
    if (command === 'scrollUntilVisible' && isRecord(argument)) {
      return selectorOf(argument.element);
    }
    if (command === 'runFlow' && isRecord(argument) && Array.isArray(argument.commands)) {
      return argument.commands.flatMap(selectorsOf);
    }
    return [];
  });
}

/** Rutas de los flujos y guiones que un paso llama (`runFlow: fichero.yaml`, `runFlow: { file: … }` o lo mismo con `runScript`). */
function calledFilesOf(step: unknown): string[] {
  if (!isRecord(step) || !('runFlow' in step || 'runScript' in step)) {
    return [];
  }
  const argument = step.runFlow ?? step.runScript;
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

/**
 * Los trozos fijos de un texto con variables (`'Total de la comida: ${MEAL_KCAL} kcal.*'` → «Total de la comida», «kcal»): lo que queda
 * al quitar las variables y los comodines `.*`, sin signos ni espacios en los bordes ni la barra de los escapes. Una variable sola
 * (`${FOOD_NAME}`) no deja ninguno: es lo que escribió el flujo.
 */
function fixedChunksOf(text: string): string[] {
  return text
    .split(/\$\{[^}]*\}|\.\*/)
    .map((chunk) => chunk.replaceAll('\\', '').replace(/^[\s:·,.]+|[\s:·,.]+$/g, ''))
    .filter((chunk) => chunk.length > 0);
}

/** Como Maestro: el selector de texto es una expresión regular que debe coincidir con TODO el texto del elemento. */
function matchesSomeText(selector: string, texts: readonly string[]): boolean {
  const pattern = new RegExp(`^(?:${selector})$`);
  return texts.some((text) => pattern.test(text));
}

describe('flujos de Maestro (e2e/)', () => {
  it('están los ocho recorridos del plan (§9.3)', () => {
    expect(entryFlows.map((flow) => flow.name).sort()).toEqual([
      'checkin-review.yaml',
      'client-records.yaml',
      'invite-redeem.yaml',
      'leave-account.yaml',
      'offline-sync.yaml',
      'plan-builder.yaml',
      'sign-up.yaml',
      'smoke-login.yaml',
    ]);
  });

  it.each(flows.map((flow) => [flow.name, flow] as const))(
    '%s: usa el appId de la variante development',
    (_name, flow) => {
      expect(flow.header.appId).toBe(`${BASE_APPLICATION_ID}.dev`);
    },
  );

  it.each(flows.map((flow) => [flow.name, flow] as const))(
    '%s: los flujos y guiones a los que llama existen',
    (_name, flow) => {
      const called = flow.steps.flatMap(calledFilesOf);
      for (const relative of called) {
        expect(fs.existsSync(path.resolve(path.dirname(flow.file), relative))).toBe(true);
      }
    },
  );

  // Un texto con `${NOMBRE}` lo completa el propio flujo (un nombre que teclea, una cifra): no se busca entero, pero sus trozos fijos
  // tienen que aparecer en algún texto de la app (así se ve una errata en «Total de la comids»).
  it.each(appFlows.map((flow) => [flow.name, flow] as const))(
    '%s: cada texto buscado existe en los textos de la app',
    (_name, flow) => {
      const texts = flow.steps
        .flatMap(selectorsOf)
        .filter((selector) => selector.kind === 'text')
        .map((selector) => selector.value);
      const missing = texts.flatMap((text) =>
        text.includes('${')
          ? fixedChunksOf(text).filter((chunk) => !uiTexts.some((ui) => ui.includes(chunk)))
          : matchesSomeText(text, uiTexts)
            ? []
            : [text],
      );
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
    for (const flow of entryFlows) {
      const kinds = new Set(flow.steps.flatMap(selectorsOf).map((selector) => selector.kind));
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

  it('el flujo que crea una cuenta usa un correo que no está en la semilla, y lee el código de ese mismo correo', () => {
    const signUp = entryFlows.find((flow) => flow.name === 'sign-up.yaml');
    const email = isRecord(signUp?.header.env) ? signUp.header.env.NEW_EMAIL : undefined;
    expect(email).toMatch(/@evocoach\.test$/);
    expect(fs.readFileSync(path.join(ROOT, 'supabase/seed.sql'), 'utf8')).not.toContain(email);
    const script = signUp?.steps.find((step) => isRecord(step) && 'runScript' in step);
    expect(script).toEqual({
      runScript: { file: 'scripts/read-email-code.js', env: { EMAIL: '${NEW_EMAIL}' } },
    });
  });

  it.each(
    entryFlows
      .filter((flow) => flow.name !== 'sign-up.yaml')
      .map((flow) => [flow.name, flow] as const),
  )('%s: el usuario y la contraseña de su cabecera son los de la semilla local', (_name, flow) => {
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
  });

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

  it.each(['invite-redeem.yaml', 'plan-builder.yaml', 'client-records.yaml', 'offline-sync.yaml'])(
    '%s: usa el código de la invitación después de copiarlo',
    (name) => {
      const steps = entryFlows.find((flow) => flow.name === name)?.steps ?? [];
      const copied = steps.findIndex((step) => isRecord(step) && 'copyTextFrom' in step);
      const typed = steps.findIndex(
        (step) =>
          isRecord(step) &&
          typeof step.inputText === 'string' &&
          step.inputText.includes('${maestro.copiedText}'),
      );
      expect(copied).toBeGreaterThanOrEqual(0);
      expect(typed).toBeGreaterThan(copied);
    },
  );

  it('el flujo de crear dieta y rutina crea y publica un plan de cada tipo', () => {
    const steps = entryFlows.find((flow) => flow.name === 'plan-builder.yaml')?.steps ?? [];
    const ids = steps
      .filter((step) => isRecord(step) && 'tapOn' in step)
      .flatMap(selectorsOf)
      .filter((selector) => selector.kind === 'id')
      .map((selector) => selector.value);
    expect(ids).toEqual(expect.arrayContaining(['plan-kind-diet', 'plan-kind-routine']));
    expect(ids.filter((id) => id === 'publish-plan')).toHaveLength(2);
  });

  /** Los pasos de un flujo de entrada (vacío si no existe: la prueba que lo pide falla por sus comprobaciones). */
  const stepsOf = (name: string): unknown[] =>
    entryFlows.find((flow) => flow.name === name)?.steps ?? [];

  /** Posición del primer paso `command` (tapOn, extendedWaitUntil…) que busca ese selector. */
  const stepIndex = (steps: readonly unknown[], command: string, selector: Selector): number =>
    steps.findIndex(
      (step) =>
        isRecord(step) &&
        command in step &&
        selectorsOf(step).some(
          (found) => found.kind === selector.kind && found.value === selector.value,
        ),
    );

  it('el flujo de registros del cliente: el profesional publica, el cliente registra y después el profesional lo ve', () => {
    const steps = stepsOf('client-records.yaml');
    const publishes = steps.flatMap((step, index) =>
      isRecord(step) &&
      'tapOn' in step &&
      selectorsOf(step).some((found) => found.value === 'publish-plan')
        ? [index]
        : [],
    );
    // Dos planes (dieta y rutina) y, solo después, el cliente marca la comida, guarda una serie, termina el entreno y guarda su peso.
    expect(publishes).toHaveLength(2);
    const journey = [
      publishes[1] ?? -1,
      stepIndex(steps, 'tapOn', { kind: 'text', value: 'Marcar «.*» como hecha' }),
      stepIndex(steps, 'tapOn', { kind: 'id', value: 'set-save-.*-1' }),
      stepIndex(steps, 'tapOn', { kind: 'id', value: 'finish-workout-button' }),
      stepIndex(steps, 'tapOn', { kind: 'id', value: 'weight-save' }),
      // Y solo entonces el profesional abre «Seguimiento» y mira el peso y el entreno.
      stepIndex(steps, 'tapOn', { kind: 'id', value: 'client-tab-tracking' }),
      stepIndex(steps, 'extendedWaitUntil', { kind: 'id', value: 'client-weight-latest' }),
      stepIndex(steps, 'assertVisible', { kind: 'id', value: 'client-workouts-count' }),
    ];
    expect(journey.every((position) => position >= 0)).toBe(true);
    expect(journey).toEqual([...journey].sort((a, b) => a - b));
  });

  it('el flujo de registros del cliente espera el mismo peso que escribe el cliente', () => {
    const steps = stepsOf('client-records.yaml');
    const field = stepIndex(steps, 'tapOn', { kind: 'id', value: 'weight-value' });
    expect(field).toBeGreaterThanOrEqual(0);
    const typed = steps[field + 1];
    expect(isRecord(typed) ? typed.inputText : undefined).toBe('${WEIGHT}');
    const waitAt = stepIndex(steps, 'extendedWaitUntil', {
      kind: 'id',
      value: 'client-weight-latest',
    });
    const texts = selectorsOf(steps[waitAt])
      .filter((found) => found.kind === 'text')
      .map((found) => found.value);
    expect(texts.some((text) => text.includes('${WEIGHT}'))).toBe(true);
  });

  it('`scrollUntilVisible` también se vigila: su selector va en `element`', () => {
    expect(selectorsOf({ scrollUntilVisible: { element: { id: 'no-existe' } } })).toEqual([
      { kind: 'id', value: 'no-existe' },
    ]);
    expect(selectorsOf({ scrollUntilVisible: { element: 'Día .*' } })).toEqual([
      { kind: 'text', value: 'Día .*' },
    ]);
  });

  // Android recorta lo que asoma por el borde y Maestro lo da por visible entero: sin centrarlo, el toque cae en la barra del sistema.
  it.each(flows.map((flow) => [flow.name, flow] as const))(
    '%s: lo que busca desplazando queda centrado antes de tocarlo',
    (_name, flow) => {
      const scrolls = flow.steps.flatMap((step) =>
        isRecord(step) && isRecord(step.scrollUntilVisible) ? [step.scrollUntilVisible] : [],
      );
      expect(scrolls.filter((scroll) => scroll.centerElement !== true)).toEqual([]);
    },
  );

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

  /** Las etiquetas de la cabecera de un flujo (`tags:`). */
  const tagsOf = (flow: Flow): string[] =>
    Array.isArray(flow.header.tags) ? flow.header.tags.map(String) : [];
  const scripts = (): Record<string, string> =>
    (
      JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')) as {
        scripts?: Record<string, string>;
      }
    ).scripts ?? {};

  it('`npm run e2e` lanza la carpeta (todos los flujos de entrada y no los subflujos) sin los de sin conexión, y `e2e:offline` solo esos', () => {
    // `maestro test e2e` lanza los flujos de esa carpeta y no entra en `subflows/`; si no, cada flujo tendría que estar nombrado.
    expect(scripts().e2e).toMatch(/^maestro test e2e\/? --exclude-tags=offline$/);
    expect(scripts()['e2e:offline']).toMatch(/^maestro test e2e\/? --include-tags=offline$/);
    // Solo el flujo sin conexión lleva la etiqueta: si otro la llevara, `npm run e2e` no lo lanzaría nunca.
    expect(
      entryFlows.filter((flow) => tagsOf(flow).includes('offline')).map((flow) => flow.name),
    ).toEqual(['offline-sync.yaml']);
  });

  describe('el workflow que los lanza (.github/workflows/e2e.yml)', () => {
    const source = fs.readFileSync(path.join(ROOT, '.github/workflows/e2e.yml'), 'utf8');
    const workflow = parse(source) as {
      on: Record<string, unknown>;
      jobs: { flow: { strategy: { matrix: { flow: string[] } } } };
    };

    it('lanza todos los flujos de entrada: uno nuevo no se queda fuera', () => {
      // Las `a11y-*` son la revisión de accesibilidad: las comprueba `a11y-audit.test.ts`.
      const flows = workflow.jobs.flow.strategy.matrix.flow.filter(
        (name) => !name.startsWith('a11y-'),
      );
      expect(flows.sort()).toEqual(entryFlows.map((flow) => flow.name.replace('.yaml', '')).sort());
    });

    it('corre cada noche, a mano y en los PR que tocan los flujos, y no lleva ningún secreto', () => {
      expect(Object.keys(workflow.on).sort()).toEqual([
        'pull_request',
        'schedule',
        'workflow_dispatch',
      ]);
      expect(source).not.toMatch(/secrets\./);
    });

    it('compila la app con un entorno válido que apunta a la máquina del emulador', () => {
      const lines = fs.readFileSync(path.join(E2E_DIR, 'app.env'), 'utf8').split('\n');
      const env = parseEnv(
        Object.fromEntries(
          lines.flatMap((line) => {
            const match = /^([A-Z_]+)=(\S+)/.exec(line);
            return match === null ? [] : [[match[1], match[2]]];
          }),
        ) as Record<string, string>,
      );
      expect(env.EXPO_PUBLIC_SUPABASE_URL).toBe('http://10.0.2.2:54321');
    });
  });

  describe('el flujo sin conexión (offline-sync.yaml)', () => {
    const flow = entryFlows.find((candidate) => candidate.name === 'offline-sync.yaml');
    const steps = stepsOf('offline-sync.yaml');
    /** Posición del primer paso que cumple la condición (-1 si no hay). */
    const find = (matches: (step: unknown) => boolean, from = 0): number => {
      const index = steps.slice(from).findIndex(matches);
      return index < 0 ? -1 : index + from;
    };
    const airplane = (mode: string) => (step: unknown) =>
      isRecord(step) && step.setAirplaneMode === mode;
    const tapsId = (id: string) => (step: unknown) =>
      isRecord(step) &&
      'tapOn' in step &&
      selectorsOf(step).some((found) => found.kind === 'id' && found.value === id);

    it('lleva la etiqueta `offline` y deja el modo avión quitado pase lo que pase', () => {
      expect(flow === undefined ? [] : tagsOf(flow)).toEqual(['offline']);
      expect(flow?.header.onFlowComplete).toEqual([{ setAirplaneMode: 'disabled' }]);
      // Y empieza con red, aunque el móvil se quedara en modo avión de una ejecución anterior.
      expect(steps[0]).toEqual({ setAirplaneMode: 'disabled' });
    });

    it('ningún otro flujo toca el modo avión', () => {
      const others = entryFlows.filter((candidate) => candidate.name !== 'offline-sync.yaml');
      expect(
        others.filter((other) => JSON.stringify(other.steps).includes('AirplaneMode')),
      ).toEqual([]);
    });

    it('registra el peso SIN red (modo avión antes de guardar), se cierra a lo bruto sin borrar los datos y recupera la red antes de que el profesional lo vea', () => {
      const off = find(airplane('enabled'));
      const firstSave = find(tapsId('weight-save'));
      const secondSave = find(tapsId('weight-save'), firstSave + 1);
      const kill = find((step) => step === 'stopApp');
      const reopen = find(
        (step) => step === 'launchApp' || (isRecord(step) && 'launchApp' in step),
        kill,
      );
      const on = find(airplane('disabled'), 1);
      const synced = find(
        (step) =>
          isRecord(step) &&
          'extendedWaitUntil' in step &&
          selectorsOf(step).some((found) => found.value === '.*Sincronizado.*'),
        on,
      );
      const proSignIn = find((step) => isRecord(step) && 'runFlow' in step, synced);
      const tracking = find(tapsId('client-tab-tracking'));
      const order = [off, firstSave, secondSave, kill, reopen, on, synced, proSignIn, tracking];
      expect(order.every((position) => position >= 0)).toBe(true);
      expect(order).toEqual([...order].sort((a, b) => a - b));
      // Reabrir NO borra los datos: el único `launchApp` con `clearState` es el primero.
      const launches = steps.filter((step) => isRecord(step) && 'launchApp' in step);
      const clearing = launches.filter(
        (step) => isRecord(step) && isRecord(step.launchApp) && step.launchApp.clearState === true,
      );
      expect(clearing).toHaveLength(1);
      expect(steps.indexOf(clearing[0])).toBeLessThan(off);
    });

    it('antes de quitar el modo avión comprueba que el registro espera, y tras quitarlo, que se sincroniza solo', () => {
      const off = find(airplane('enabled'));
      const on = find(airplane('disabled'), 1);
      const waiting = find(
        (step) =>
          isRecord(step) &&
          'extendedWaitUntil' in step &&
          selectorsOf(step).some((found) => found.value === '.*(pendiente|en espera).*'),
        off,
      );
      // Sin red la insignia dice que espera, también tras cerrar y abrir la app (la cola persiste).
      const waitingAgain = find(
        (step) =>
          isRecord(step) &&
          'extendedWaitUntil' in step &&
          selectorsOf(step).some((found) => found.value === '.*(pendiente|en espera).*'),
        waiting + 1,
      );
      expect(waiting).toBeGreaterThan(off);
      expect(waitingAgain).toBeGreaterThan(find((step) => step === 'stopApp'));
      expect(waitingAgain).toBeLessThan(on);
      // Y tras recuperar la red nadie pulsa «Sincronizar ahora»: la cola se vacía sola.
      const syncNowTaps = steps.flatMap((step, index) => (tapsId('sync-now')(step) ? [index] : []));
      expect(syncNowTaps).toEqual([]);
    });

    it('guarda dos pesos distintos el mismo día (el segundo corrige al primero) y el profesional espera el segundo y no el primero', () => {
      const env = isRecord(flow?.header.env) ? flow.header.env : {};
      expect(env.WEIGHT_FIRST).toBeDefined();
      expect(env.WEIGHT_FINAL).toBeDefined();
      expect(env.WEIGHT_FIRST).not.toBe(env.WEIGHT_FINAL);
      const typed = steps.flatMap((step, index) =>
        isRecord(step) &&
        typeof step.inputText === 'string' &&
        step.inputText.startsWith('${WEIGHT')
          ? [[index, step.inputText] as const]
          : [],
      );
      expect(typed.map(([, text]) => text)).toEqual(['${WEIGHT_FIRST}', '${WEIGHT_FINAL}']);
      // Cada uno se teclea justo tras tocar el campo del peso.
      for (const [index] of typed) {
        expect(tapsId('weight-value')(steps[index - 1])).toBe(true);
      }
      const tracking = find(tapsId('client-tab-tracking'));
      const expects = (variable: string, command: string) =>
        steps
          .slice(tracking)
          .some(
            (step) =>
              isRecord(step) &&
              command in step &&
              selectorsOf(step).some(
                (found) => found.kind === 'text' && found.value.includes('${' + variable + '}'),
              ),
          );
      expect(expects('WEIGHT_FINAL', 'extendedWaitUntil')).toBe(true);
      expect(expects('WEIGHT_FIRST', 'assertNotVisible')).toBe(true);
    });
  });

  describe('el flujo del check-in (checkin-review.yaml)', () => {
    const steps = stepsOf('checkin-review.yaml');
    const flow = entryFlows.find((candidate) => candidate.name === 'checkin-review.yaml');
    const seed = fs.readFileSync(path.join(ROOT, 'supabase/seed.sql'), 'utf8');
    const find = (matches: (step: unknown) => boolean, from = 0): number => {
      const index = steps.slice(from).findIndex(matches);
      return index < 0 ? -1 : index + from;
    };
    const tapsId = (id: string) => (step: unknown) =>
      isRecord(step) &&
      'tapOn' in step &&
      selectorsOf(step).some((found) => found.kind === 'id' && found.value === id);
    const waitsId = (id: string) => (step: unknown) =>
      isRecord(step) &&
      'extendedWaitUntil' in step &&
      selectorsOf(step).some((found) => found.kind === 'id' && found.value === id);
    /** Los usuarios con los que inicia sesión, en orden (la variable de `EMAIL` de cada llamada a `sign-in.yaml`). */
    const signIns = steps.flatMap((step) =>
      isRecord(step) &&
      isRecord(step.runFlow) &&
      step.runFlow.file === 'subflows/sign-in.yaml' &&
      isRecord(step.runFlow.env)
        ? [String(step.runFlow.env.EMAIL)]
        : [],
    );

    it('no da de alta a nadie: sus usuarios de la semilla llegan con el alta hecha', () => {
      expect(JSON.stringify(steps)).not.toContain('Completar el alta');
      expect(JSON.stringify(steps)).not.toContain('Soy cliente');
      expect(JSON.stringify(steps)).not.toContain('Soy profesional');
    });

    it('entra primero como cliente, después como profesional y por último otra vez como cliente, cerrando la sesión entre uno y otro', () => {
      expect(signIns).toEqual(['${CLIENT_EMAIL}', '${PRO_EMAIL}', '${CLIENT_EMAIL}']);
      const at = (file: string) => (step: unknown) =>
        isRecord(step) &&
        (step.runFlow === file || (isRecord(step.runFlow) && step.runFlow.file === file));
      const first = find(at('subflows/sign-in.yaml'));
      const second = find(at('subflows/sign-in.yaml'), first + 1);
      const third = find(at('subflows/sign-in.yaml'), second + 1);
      // Sin cerrar la sesión, el inicio de sesión siguiente no encontraría la pantalla de acceso.
      expect(find(at('subflows/sign-out.yaml'), first)).toBeLessThan(second);
      expect(find(at('subflows/sign-out.yaml'), second)).toBeLessThan(third);
      expect(find(at('subflows/sign-out.yaml'), first)).toBeGreaterThan(first);
    });

    it('el cliente envía, el profesional revisa y el cliente lee el comentario, en ese orden', () => {
      const send = find(tapsId('checkin-send'));
      const sent = find(
        (step) =>
          isRecord(step) &&
          'extendedWaitUntil' in step &&
          selectorsOf(step).some((found) => found.value === 'Enviado, pendiente de revisión'),
        send,
      );
      const inbox = find(tapsId('clients-open-checkins'), sent);
      const typed = find((step) => isRecord(step) && step.inputText === '${FEEDBACK}', inbox);
      const review = find(tapsId('checkin-review-send'), typed);
      const given = find(waitsId('checkin-review-given'), review);
      const history = find(waitsId('checkin-sent-feedback'), given);
      const read = find(
        (step) => isRecord(step) && 'assertVisible' in step && step.assertVisible === '${FEEDBACK}',
        history,
      );
      const order = [send, sent, inbox, typed, review, given, history, read];
      expect(order.every((position) => position >= 0)).toBe(true);
      expect(order).toEqual([...order].sort((a, b) => a - b));
      // El comentario se teclea en su campo.
      expect(tapsId('checkin-review-feedback')(steps[typed - 1])).toBe(true);
    });

    it('responde la escala con un valor entre 1 y 10, antes de enviar', () => {
      const scale = find(tapsId('checkin-q-.*-7'));
      expect(scale).toBeGreaterThanOrEqual(0);
      expect(scale).toBeLessThan(find(tapsId('checkin-send')));
    });

    it('el flujo no lleva etiqueta: `npm run e2e` lo lanza con los demás', () => {
      expect(flow === undefined ? ['?'] : tagsOf(flow)).toEqual([]);
    });

    it('la semilla deja a `pro-e` y `cli-e` con el alta hecha, el vínculo y un check-in por responder, sin asignación (el job no crea otro)', () => {
      const pro = '14141414-1414-4414-8414-141414141414';
      const client = '41414141-4141-4141-8141-414141414141';
      expect(seed).toMatch(new RegExp(`set role = 'professional'[^;]*where id = '${pro}'`));
      expect(seed).toMatch(new RegExp(`set role = 'client'[^;]*where id = '${client}'`));
      expect(seed).toMatch(/onboarding_completed_at = now\(\)\s+where id = '14141414/);
      expect(seed).toContain('insert into public.client_links');
      // La asignación (plantilla y día) no se escribe: con ella, el job de pg_cron crearía un segundo check-in durante el flujo.
      const links = seed.slice(seed.indexOf('insert into public.client_links'));
      expect(links.slice(0, links.indexOf(';'))).not.toContain('checkin_template_id');
      expect(seed).toMatch(new RegExp(`insert into public.checkins[^;]*'${client}', '${pro}'`));
      // Y la pregunta obligatoria es una escala, la que el flujo contesta.
      expect(seed).toMatch(/'scale', 'Como te has sentido esta semana', true/);
    });
  });
});

describe('textos con variables', () => {
  it('quedan los trozos fijos, sin las variables ni los comodines', () => {
    expect(fixedChunksOf('Total de la comida: ${MEAL_KCAL} kcal.*')).toEqual([
      'Total de la comida',
      'kcal',
    ]);
    expect(fixedChunksOf('${FOOD_NAME}')).toEqual([]);
    expect(fixedChunksOf('${EXERCISE_NAME}.*')).toEqual([]);
    expect(fixedChunksOf('Marcar «${MEAL}» como hecha')).toEqual(['Marcar «', '» como hecha']);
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
