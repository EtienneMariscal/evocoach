/**
 * Comprueba las claves de i18n (plan §8.3 y §10.1: «claves i18n» en `app-check`). Se ejecuta con `npm run i18n:check`.
 *
 *   faltante   una clave que el código usa (`t('ns:clave')`, `i18nKey="ns:clave"`) y no está en el idioma base
 *   huérfana   una clave definida en el idioma base que nada usa (texto muerto: se borra o se usa)
 *   paridad    un idioma tiene claves de más o de menos respecto al base, o un texto vacío
 *
 * Reglas del análisis (es estático, no ejecuta nada):
 *   - Sin espacio de nombres, la clave es del espacio por defecto (`common`).
 *   - Los plurales de i18next (`clave_one`, `clave_other`…) cuentan como la clave `clave`.
 *   - Las claves que se componen en tiempo de ejecución (`t(\`errors:\${code}\`)`) no se pueden ver: sus espacios de nombres se
 *     declaran en DYNAMIC_PREFIXES y no cuentan como huérfanas. Las claves usadas SOLO en pruebas no cuentan como usadas.
 */
const fs = require('node:fs');
const path = require('node:path');

const DEFAULTS = {
  srcDir: 'src',
  localesDir: 'src/core/i18n/locales',
  baseLanguage: 'es',
  defaultNS: 'common',
  dynamicPrefixes: [
    'access:kinds.',
    'errors:',
    'auth:validation.',
    'onboarding:validation.',
    'onboarding:specialties.',
    'onboarding:consents.items.',
    'library:form.validation.',
    'library:exerciseForm.validation.',
    'plans:form.validation.',
    'plans:builder.validation.',
    'plans:builder.weekdays.hint.',
    'plans:builder.weekdays.names.',
    'plans:assign.validation.',
    'tracking:weight.validation.',
    'tracking:measurements.validation.',
    'workouts:session.validation.',
    'photos:save.pose.',
    'photos:save.validation.',
    'checkins:form.validation.',
    'checkins:question.validation.',
    'checkins:question.types.',
    'checkins:question.typeDescriptions.',
    'checkins:assignment.weekdays.',
    'checkins:assignment.every.',
    'checkins:client.form.errors.',
    'checkins:review.feedback.errors.',
    'reminders:kinds.',
    'reports:reasons.',
    'reminders:silent.',
    'reminders:weekdays.',
    'reminders:form.when.',
    'reminders:validation.',
    'reminders:notification.',
  ],
};

const PLURAL_SUFFIX = /_(zero|one|two|few|many|other)$/;
const SOURCE_FILE = /\.(ts|tsx)$/;
const TEST_FILE = /(\.test\.|[\\/]__tests__[\\/]|\.d\.ts$)/;

function flatten(value, prefix = '') {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return [[prefix, value]];
  }
  return Object.entries(value).flatMap(([key, child]) =>
    flatten(child, prefix === '' ? key : `${prefix}.${key}`),
  );
}

function normalizeKey(key) {
  return key.replace(PLURAL_SUFFIX, '');
}

function walk(dir, visit) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== 'node_modules') walk(full, visit);
    } else {
      visit(full);
    }
  }
}

/** Las definiciones de un idioma: `ns:clave` (con el sufijo de plural normalizado) → valores. */
function loadLanguage(localesDir, language) {
  const dir = path.join(localesDir, language);
  const keys = new Map();
  const empty = [];
  if (!fs.existsSync(dir)) return { keys, empty, namespaces: [] };
  const namespaces = [];
  for (const file of fs.readdirSync(dir).filter((name) => name.endsWith('.json'))) {
    const ns = file.replace(/\.json$/, '');
    namespaces.push(ns);
    const parsed = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
    for (const [key, value] of flatten(parsed)) {
      const full = `${ns}:${normalizeKey(key)}`;
      keys.set(full, true);
      if (typeof value !== 'string' || value.trim() === '') empty.push(`${ns}:${key}`);
    }
  }
  return { keys, empty, namespaces };
}

/** Las claves que usa el código fuente (sin pruebas), con su espacio de nombres. */
function findUsedKeys(srcDir, defaultNS) {
  const used = new Map(); // clave → fichero donde se usa por primera vez
  const patterns = [
    /\bt\(\s*(['"`])([A-Za-z][\w:.-]*)\1/g,
    /\bi18nKey=\{?\s*(['"`])([A-Za-z][\w:.-]*)\1/g,
  ];
  walk(srcDir, (file) => {
    if (!SOURCE_FILE.test(file) || TEST_FILE.test(file)) return;
    const text = fs.readFileSync(file, 'utf8');
    for (const pattern of patterns) {
      for (const match of text.matchAll(pattern)) {
        const raw = match[2];
        const key = raw.includes(':') ? raw : `${defaultNS}:${raw}`;
        const normalized = `${key.split(':')[0]}:${normalizeKey(key.split(':').slice(1).join(':'))}`;
        if (!used.has(normalized)) used.set(normalized, path.relative(process.cwd(), file));
      }
    }
  });
  return used;
}

function checkI18n(options = {}) {
  const { root = process.cwd(), ...rest } = options;
  const config = { ...DEFAULTS, ...rest };
  const localesDir = path.resolve(root, config.localesDir);
  const srcDir = path.resolve(root, config.srcDir);
  const errors = [];

  const base = loadLanguage(localesDir, config.baseLanguage);
  if (base.keys.size === 0) {
    errors.push(`No hay textos del idioma base «${config.baseLanguage}» en ${config.localesDir}.`);
    return { errors, used: 0, defined: 0 };
  }
  for (const key of base.empty)
    errors.push(`vacía: «${key}» (${config.baseLanguage}) no tiene texto.`);

  const used = findUsedKeys(srcDir, config.defaultNS);
  for (const [key, file] of used) {
    if (!base.keys.has(key))
      errors.push(`faltante: «${key}» se usa en ${file} y no está en ${config.baseLanguage}.`);
  }
  for (const key of base.keys.keys()) {
    const dynamic = config.dynamicPrefixes.some((prefix) => key.startsWith(prefix));
    if (!used.has(key) && !dynamic)
      errors.push(`huérfana: «${key}» está definida en ${config.baseLanguage} y nada la usa.`);
  }

  const others = fs
    .readdirSync(localesDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name !== config.baseLanguage)
    .map((entry) => entry.name);
  for (const language of others) {
    const current = loadLanguage(localesDir, language);
    for (const key of base.keys.keys()) {
      if (!current.keys.has(key)) errors.push(`paridad: «${key}» falta en ${language}.`);
    }
    for (const key of current.keys.keys()) {
      if (!base.keys.has(key))
        errors.push(`paridad: «${key}» está en ${language} y no en ${config.baseLanguage}.`);
    }
    for (const key of current.empty) errors.push(`vacía: «${key}» (${language}) no tiene texto.`);
  }

  return { errors, used: used.size, defined: base.keys.size };
}

module.exports = { checkI18n, normalizeKey };

if (require.main === module) {
  const { errors, used, defined } = checkI18n();
  if (errors.length > 0) {
    process.stderr.write(
      `i18n: ${errors.length} problema(s)\n${errors.map((e) => `  - ${e}`).join('\n')}\n`,
    );
    process.exit(1);
  }
  process.stdout.write(
    `i18n: ${defined} claves definidas, ${used} usadas, sin faltantes ni huérfanas.\n`,
  );
}
