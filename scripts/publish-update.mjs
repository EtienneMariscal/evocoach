/**
 * Publica una actualización sin build para quien tiene instalada la app de pruebas (ADR 0088, `docs/runbooks/actualizaciones.md`).
 * Uso: `npm run update:preview -- "Qué cambia"`. Con `--dry-run` hace todas las comprobaciones y no publica.
 *
 * LLEGA A LOS MÓVILES DE LOS TESTERS. Por eso solo publica lo que ya está en `main`, y solo si hay una build que pueda recibirlo.
 */
import { spawnSync } from 'node:child_process';

const CHANNEL = 'preview';
// `eas update` no lee el `env` de `eas.json`: sin esto la actualización diría que es la variante de desarrollo.
const env = { ...process.env, APP_VARIANT: 'staging' };

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const message = args
  .filter((arg) => arg !== '--dry-run')
  .join(' ')
  .trim();

function fail(text) {
  process.stderr.write(`\n${text}\n`);
  process.exit(1);
}

function run(command, commandArgs, options = {}) {
  const result = spawnSync(command, commandArgs, { encoding: 'utf8', env, ...options });
  if (result.status !== 0) {
    fail(`Ha fallado: ${commandArgs.join(' ')}\n${result.stderr ?? ''}`);
  }
  return (result.stdout ?? '').trim();
}

const git = (...gitArgs) => run('git', gitArgs);

/** Por el npm que lanzó este script y sin shell: el mensaje puede llevar comillas o cualquier otro signo. */
function npx(commandArgs, options) {
  return run(process.execPath, [npmCli, 'exec', '--yes', '--', ...commandArgs], options);
}

const npmCli = process.env.npm_execpath;
if (npmCli === undefined) {
  fail('Lánzalo con npm: npm run update:preview -- "Qué cambia"');
}
if (message === '') {
  fail('Falta decir qué cambia: npm run update:preview -- "Qué cambia"');
}
// `docs/` no viaja en la app: unas notas sin guardar no cambian lo que se publica.
if (git('status', '--porcelain', '--', ':!docs') !== '') {
  fail('Hay cambios sin guardar en git. Se publicaría algo que no está en ningún commit.');
}
git('fetch', '--quiet', 'origin', 'main');
if (git('rev-parse', 'HEAD') !== git('rev-parse', 'origin/main')) {
  fail(
    'Esto no es el último `main`. Solo se publica lo que ya está fusionado: actualiza `main` y repite.',
  );
}

const { runtimeVersion } = JSON.parse(npx(['expo', 'config', '--json']));
const builds = JSON.parse(
  npx([
    'eas-cli',
    'build:list',
    '--platform=android',
    `--channel=${CHANNEL}`,
    `--runtime-version=${runtimeVersion}`,
    '--status=finished',
    '--limit=1',
    '--json',
    '--non-interactive',
  ]),
);
if (builds.length === 0) {
  fail(
    `Ninguna build puede recibir esta actualización (versión nativa ${runtimeVersion}). ` +
      'Ha cambiado la parte nativa desde la última: hace falta una build nueva.',
  );
}

process.stdout.write(`La recibirá la build ${builds[0].id} (versión nativa ${runtimeVersion}).\n`);
if (dryRun) {
  process.stdout.write('Todo correcto. No se ha publicado nada (--dry-run).\n');
} else {
  npx(
    [
      'eas-cli',
      'update',
      '--platform=android',
      `--channel=${CHANNEL}`,
      `--environment=${CHANNEL}`,
      `--message=${message}`,
      '--non-interactive',
    ],
    { stdio: 'inherit' },
  );
}
