/// <reference types="node" />
// Revisión de accesibilidad en un emulador (T10.1, ADR 0099): abre cada pantalla de la app por su enlace, la recorre entera y mira lo mismo que lee TalkBack
// (`inspect.ts`). Deja en `dist/e2e/report` una captura de cada tramo y la lista de problemas, y falla si hay alguno.
//
//   node e2e/a11y/audit.ts <professional|client|account> <normal|large>
//
// `large` es la letra al 200 % en una pantalla de 320 dp de ancho: lo más grande que deja Android. La lanza el CI (`.github/workflows/e2e.yml`) contra el Supabase
// recién sembrado de esa máquina; en un móvil no, porque borra los datos de la app y cambia sus ajustes.
import { execFileSync } from 'node:child_process';
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';

import { flatten, inspect, nameOf, parseDump, type Problem, type UiNode } from './inspect.ts';
import { JOBS, type Step, type Visit } from './routes.ts';

const APP = 'es.evocoach.dev';
const SCHEME = 'evocoach-development';
const PASSWORD = 'evocoach-local-2026';
const REPORT = join('dist', 'e2e', 'report');
const SIZES = { normal: { font: '1.0', dpWide: 411 }, large: { font: '2.0', dpWide: 320 } };
/** Tramos de una pantalla: si no se acaba con estos, falla, porque el resto quedaría sin mirar. */
const MAX_PARTS = 20;

const [job = '', sizeName = ''] = process.argv.slice(2);
const zones = JOBS[job];
const size = sizeName === 'normal' || sizeName === 'large' ? SIZES[sizeName] : undefined;
if (zones === undefined || size === undefined) {
  throw new Error('Uso: node e2e/a11y/audit.ts <professional|client|account> <normal|large>');
}

const adb = (...args: string[]): Buffer =>
  execFileSync('adb', args, { maxBuffer: 64 * 1024 * 1024 });
const shell = (command: string): string => adb('shell', command).toString('utf8');

const widthPx = Number(/(\d+)x\d+/.exec(shell('wm size'))?.[1]);
/** Píxeles por dp mientras se mira; para entrar se usa el tamaño normal. */
let density = 1;
function setSize({ font, dpWide }: { font: string; dpWide: number }): void {
  density = widthPx / dpWide;
  shell(`settings put system font_scale ${font}`);
  shell(`wm density ${Math.round(density * 160)}`);
}

async function read(): Promise<UiNode> {
  for (let tries = 0; ; tries += 1) {
    const xml = adb('exec-out', 'uiautomator', 'dump', '/dev/tty').toString('utf8');
    if (xml.includes('<node')) {
      return parseDump(xml);
    }
    if (tries === 10) {
      throw new Error(`Android no da el árbol de la pantalla: ${xml.slice(0, 200)}`);
    }
    await wait(500);
  }
}

/** La pantalla cuando deja de cambiar y ya no carga. */
async function settled(): Promise<UiNode> {
  let before = '';
  for (let tries = 0; tries < 25; tries += 1) {
    const root = await read();
    const now = JSON.stringify(root);
    if (now === before && !flatten(root).some((node) => node.type === 'ProgressBar')) {
      return root;
    }
    before = now;
    await wait(400);
  }
  return read();
}

const ofApp = (root: UiNode): UiNode[] => flatten(root).filter((node) => node.type !== '');
const middle = ({ bounds }: UiNode): string =>
  `${Math.round((bounds.left + bounds.right) / 2)} ${Math.round((bounds.top + bounds.bottom) / 2)}`;

/** Lo que se desplaza en la pantalla: lo más alto, si hay varios. */
const scrollerOf = (root: UiNode): UiNode | undefined =>
  ofApp(root)
    .filter((node) => node.scrollable && node.type !== 'HorizontalScrollView')
    .sort((a, b) => b.bounds.bottom - b.bounds.top - (a.bounds.bottom - a.bounds.top))[0];

/** Arrastra de una altura a otra de lo que se desplaza (0 arriba, 1 abajo). `false` si no hay nada que desplazar. */
async function drag(root: UiNode, from: number, to: number, ms: number): Promise<boolean> {
  const scroller = scrollerOf(root);
  if (scroller === undefined) {
    return false;
  }
  const { left, top, bottom } = scroller.bounds;
  // Por el margen, donde no hay controles: un gesto rápido que empieza sobre un botón a veces lo pulsa (abría «¿Publicar los cambios?»).
  const x = Math.round(left + 8 * density);
  const at = (part: number) => Math.round(top + (bottom - top) * part);
  shell(`input swipe ${x} ${at(from)} ${x} ${at(to)} ${ms}`);
  await wait(300);
  return true;
}
/** Baja más de media pantalla, despacio para que no siga sola. */
const scrollDown = (root: UiNode): Promise<boolean> => drag(root, 0.85, 0.2, 700);

/** Sube hasta que la pantalla deja de moverse: con la letra al 200 % un plan ocupa más de lo que suben tres gestos. */
async function scrollToTop(): Promise<void> {
  let root = await settled();
  let before = '';
  // Un gesto suelto puede perderse: se hacen al menos tres antes de dar por buena una pantalla quieta.
  for (let flings = 0; flings < MAX_PARTS; flings += 1) {
    const now = JSON.stringify(root);
    if ((flings >= 3 && now === before) || !(await drag(root, 0.2, 0.9, 80))) {
      return;
    }
    before = now;
    root = await settled();
  }
}

async function find(target: string): Promise<UiNode> {
  const label = new RegExp(`^(?:${target})$`, 'u');
  let root = await settled();
  for (let part = 0; part < MAX_PARTS; part += 1) {
    const nodes = ofApp(root).filter(
      (node) => node.id === target || (node.clickable && label.test(nameOf(node))),
    );
    // El último elemento puede asomar solo por el borde: se toca cuando se ve entero.
    const found = nodes.find((node) => node.bounds.bottom - node.bounds.top >= 24 * density);
    if (found !== undefined) {
      return found;
    }
    if (!(await scrollDown(root))) {
      break;
    }
    root = await settled();
  }
  throw new Error(`No aparece «${target}»`);
}

async function perform(step: Step): Promise<void> {
  if ('tap' in step) {
    shell(`input tap ${middle(await find(step.tap))}`);
    return;
  }
  shell(`input tap ${middle(await find(step.into))}`);
  await wait(500);
  shell(`input text '${step.type.replaceAll(' ', '%s')}'`);
  await wait(300);
  if (shell('dumpsys input_method').includes('mInputShown=true')) {
    shell('input keyevent KEYCODE_BACK');
  }
}

const open = (link: string): string =>
  shell(`am start -W -a android.intent.action.VIEW -d '${SCHEME}://${link}' ${APP}`);

/** Borra la app y entra con esa cuenta, a tamaño normal: lo que se revisa viene después. */
async function enter(email: string | null): Promise<void> {
  shell(`pm clear ${APP}`);
  // En español, como un móvil de aquí: el emulador viene en inglés y partiría las palabras con las reglas de ese idioma.
  shell(`cmd locale set-app-locales ${APP} --user 0 --locales es-ES`);
  if (email === null) {
    return;
  }
  setSize(SIZES.normal);
  open('login');
  await perform({ type: email, into: 'login-email' });
  await perform({ type: PASSWORD, into: 'login-password' });
  await perform({ tap: 'login-submit' });
  for (
    let tries = 0;
    ofApp(await settled()).some((node) => node.id === 'login-submit');
    tries += 1
  ) {
    if (tries === 20) {
      throw new Error(`No entra con ${email}`);
    }
  }
  shell(`am force-stop ${APP}`);
}

type Finding = Problem & { screen: string };
const findings = new Map<string, Finding>();
const failures: string[] = [];

async function look(zone: string, visit: Visit): Promise<void> {
  const screen = [zone, visit.route.replace(/^.*\)\//, ''), visit.as]
    .filter((part) => part !== undefined)
    .join('/');
  const file = screen.replaceAll(/[^\w-]+/g, '_');
  open(visit.open ?? visit.route);
  const steps = visit.steps ?? [];
  if (steps.length > 0) {
    // Una pestaña se queda donde la dejó la visita anterior, y lo que hay que tocar está arriba.
    await scrollToTop();
  }
  for (const step of steps) {
    await perform(step);
  }
  let before = '';
  for (let part = 1; part <= (visit.parts ?? MAX_PARTS + 1); part += 1) {
    const root = await settled();
    const now = JSON.stringify(root);
    if (now === before) {
      break;
    }
    if (part > MAX_PARTS) {
      throw new Error(`No se acaba en ${MAX_PARTS} tramos`);
    }
    before = now;
    const picture = adb('exec-out', 'screencap', '-p');
    // Las pantallas con fotos no se dejan capturar (ADR 0087): se revisa su árbol y no hay imagen.
    if (picture.length > 0) {
      writeFileSync(join(REPORT, `${file}-${part}.png`), picture);
    }
    writeFileSync(join(REPORT, `${file}-${part}.json`), now);
    for (const problem of inspect(root, density)) {
      const hinted = (visit.hinted ?? []).some((name) => problem.what.includes(`«${name}»`));
      if (problem.kind === 'unread-text' && hinted) {
        continue;
      }
      // El mismo problema se ve en varios tramos de la misma pantalla: cuenta una vez.
      findings.set(`${screen} ${problem.kind} ${problem.what}`, { screen, ...problem });
    }
    if (!(await scrollDown(root))) {
      break;
    }
  }
}

mkdirSync(REPORT, { recursive: true });
const support = join('supabase', 'tests', 'database', 'support');
const world = [
  'begin;',
  readFileSync(join(support, 'harness.psql'), 'utf8'),
  readFileSync(join(support, 'pair_data.psql'), 'utf8'),
  readFileSync(join('e2e', 'a11y', 'world.sql'), 'utf8'),
  'commit;',
].join('\n');
execFileSync(
  'docker',
  'exec -i supabase_db_evocoach psql -U postgres -d postgres -X -q -v ON_ERROR_STOP=1'.split(' '),
  { input: world, stdio: ['pipe', 'ignore', 'inherit'] },
);

for (const zone of zones) {
  await enter(zone.email);
  setSize(size);
  for (const visit of zone.visits) {
    const started = Date.now();
    try {
      await look(zone.name, visit);
    } catch (error) {
      failures.push(`${zone.name} ${visit.route}: ${error instanceof Error ? error.message : ''}`);
    }
    process.stdout.write(
      `${zone.name} ${visit.route} ${visit.as ?? ''} ${((Date.now() - started) / 1000).toFixed(0)} s\n`,
    );
  }
}

const lines = [
  ...[...findings.values()].map(
    ({ screen, kind, what, detail }) => `- ${kind} · ${screen} · ${what} · ${detail}`,
  ),
  ...failures.map((failure) => `- sin revisar · ${failure}`),
];
const summary = `## Accesibilidad: ${job}, ${sizeName}\n\n${lines.join('\n') || 'Sin problemas.'}\n`;
process.stdout.write(`\n${summary}`);
writeFileSync(join(REPORT, 'a11y.md'), summary);
if (process.env.GITHUB_STEP_SUMMARY !== undefined) {
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
}
process.exitCode = lines.length === 0 ? 0 : 1;
