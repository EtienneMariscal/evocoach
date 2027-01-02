// Comprueba cuándo se publican las páginas legales (src/lib/legal.ts): que un borrador no llegue al dominio y que no falte ningún
// dato. Construye la web varias veces, cada una en su carpeta temporal. Uso: `npm run legal`.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const ASTRO = join(ROOT, 'node_modules', 'astro', 'bin', 'astro.mjs');
const SLUGS = ['privacidad', 'terminos', 'eliminar-cuenta', 'soporte'];
const OWNER = {
  LEGAL_OWNER_NAME: 'Persona de Prueba',
  LEGAL_OWNER_TAX_ID: '00000000T',
  LEGAL_OWNER_ADDRESS: 'Calle Inventada 1',
  LEGAL_CONTACT_EMAIL: 'prueba@example.com',
};
const EMPTY = Object.fromEntries(
  ['LEGAL_PAGES', 'VERCEL_ENV', ...Object.keys(OWNER)].map((name) => [name, '']),
);

const scratch = mkdtempSync(join(tmpdir(), 'evocoach-legal-'));
const failures = [];

function check(what, ok) {
  console.log(`  ${ok ? 'bien ' : 'FALLO'} ${what}`);
  if (!ok) failures.push(what);
}

function build(name, env) {
  const out = join(scratch, name);
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [ASTRO, 'build', '--outDir', out], {
      cwd: ROOT,
      env: { ...process.env, ...EMPTY, PUBLIC_ALLOW_INDEXING: 'true', ...env },
    });
    let log = '';
    child.stdout.on('data', (chunk) => (log += chunk));
    child.stderr.on('data', (chunk) => (log += chunk));
    child.on('close', (code) => {
      const page = (slug) => {
        const file = join(out, slug, 'index.html');
        return existsSync(file) ? readFileSync(file, 'utf8') : undefined;
      };
      resolve({ ok: code === 0, log, page });
    });
  });
}

try {
  const written = readdirSync(join(ROOT, 'src', 'legal')).map((file) => file.replace(/\.md$/, ''));
  check(
    'esta comprobación conoce todos los textos',
    written.length === SLUGS.length && SLUGS.every((slug) => written.includes(slug)),
  );

  // De uno en uno: Astro comparte una carpeta de trabajo entre builds.
  const hidden = await build('oculta', { VERCEL_ENV: 'production' });
  check('sin configurar, el dominio se construye', hidden.ok);
  check(
    'y no lleva ninguna página legal',
    SLUGS.every((slug) => hidden.page(slug) === undefined),
  );
  check('ni enlaces a ellas', !hidden.page('.')?.includes('/privacidad"'));

  const draft = await build('borrador', { VERCEL_ENV: 'preview' });
  const drafts = SLUGS.map((slug) => draft.page(slug) ?? '');
  check('una vista previa las lleva todas', draft.ok && drafts.every((html) => html !== ''));
  check(
    'avisa de que son un borrador',
    drafts.every((html) => html.includes('Borrador.')),
  );
  check(
    'y no se indexan',
    drafts.every((html) => html.includes('noindex')),
  );

  const leaked = await build('fuga', { LEGAL_PAGES: 'draft', VERCEL_ENV: 'production' });
  check('el dominio no acepta un borrador', !leaked.ok && leaked.log.includes('borrador'));

  const anonymous = await build('sin-titular', { LEGAL_PAGES: 'published' });
  check(
    'publicar sin los datos del titular falla y dice cuáles',
    !anonymous.ok && /faltan: name, taxId, address, email/.test(anonymous.log),
  );

  const published = await build('publicada', { LEGAL_PAGES: 'published', ...OWNER });
  const pending = SLUGS.filter((slug) =>
    /^status: borrador$/m.test(readFileSync(join(ROOT, 'src', 'legal', `${slug}.md`), 'utf8')),
  );
  if (pending.length > 0) {
    check(
      'publicar con textos en borrador falla y dice cuáles',
      !published.ok && pending.every((slug) => published.log.includes(slug)),
    );
  } else {
    check(
      'la política y los términos publicados nombran al titular',
      ['privacidad', 'terminos'].every((slug) =>
        published.page(slug)?.includes(OWNER.LEGAL_OWNER_NAME),
      ),
    );
    if (!published.ok) console.log(published.log.match(/Páginas legales sin publicar.*/)?.[0]);
    check(
      'y ninguna página lleva nada pendiente',
      published.ok && SLUGS.every((slug) => !/Borrador\.|pendiente\]/.test(published.page(slug))),
    );
  }
} finally {
  rmSync(scratch, { recursive: true, force: true });
}

if (failures.length > 0) {
  console.error(`\n${failures.length} fallo(s).`);
  process.exit(1);
}
console.log('\nTodo bien.');
