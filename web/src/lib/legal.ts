/**
 * Las páginas legales (T9.8): cuándo se publican, sus textos y los datos del titular.
 *
 * Los textos están en `src/legal/*.md` y los datos personales del titular NO: el repositorio es público, así que llegan por variables
 * del build (`.env.example`). Un texto sin revisar no puede acabar en el dominio por descuido: hacen falta `LEGAL_PAGES=published`,
 * todos los datos del titular y `status: aprobado` en cada texto, sin ningún «[…, pendiente]»; si falta algo, el build falla.
 */
import type { MarkdownInstance } from 'astro';

interface LegalFrontmatter {
  title: string;
  description: string;
  lede: string;
  /** Qué tarjeta de contacto lleva arriba. */
  contact: 'responsable' | 'titular' | 'borrado' | 'soporte';
  version?: string;
  updated: string;
  status: 'borrador' | 'aprobado';
}

export interface LegalPage {
  slug: string;
  frontmatter: LegalFrontmatter;
  Content: MarkdownInstance<LegalFrontmatter>['Content'];
}

type LegalMode = 'hidden' | 'draft' | 'published';

const env = import.meta.env as Record<string, string | boolean | undefined>;

function text(name: string): string | undefined {
  const value = env[name];
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;
}

function readMode(): LegalMode {
  const value = text('LEGAL_PAGES');
  if (value === undefined) {
    return env.DEV === true || text('VERCEL_ENV') === 'preview' ? 'draft' : 'hidden';
  }
  if (value !== 'hidden' && value !== 'draft' && value !== 'published') {
    throw new Error(`LEGAL_PAGES no puede ser «${value}»: usa hidden, draft o published.`);
  }
  if (value === 'draft' && text('VERCEL_ENV') === 'production') {
    throw new Error('LEGAL_PAGES=draft publicaría un borrador en el dominio. Usa hidden.');
  }
  return value;
}

const OWNER = {
  name: text('LEGAL_OWNER_NAME'),
  taxId: text('LEGAL_OWNER_TAX_ID'),
  address: text('LEGAL_OWNER_ADDRESS'),
  email: text('LEGAL_CONTACT_EMAIL'),
};

const MODE = readMode();

const files = import.meta.glob<MarkdownInstance<LegalFrontmatter>>('../legal/*.md', {
  eager: true,
});

const pages: readonly LegalPage[] = Object.entries(files).map(([path, file]) => ({
  slug: path.replace(/^.*\/(.+)\.md$/, '$1'),
  frontmatter: file.frontmatter,
  Content: file.Content,
}));

if (MODE === 'published') {
  const missing = Object.entries(OWNER).flatMap(([key, value]) =>
    value === undefined ? [key] : [],
  );
  if (missing.length > 0) {
    throw new Error(`Páginas legales sin publicar. Datos que faltan: ${missing.join(', ')}.`);
  }
  const drafts = pages.filter((page) => page.frontmatter.status !== 'aprobado');
  if (drafts.length > 0) {
    const slugs = drafts.map((page) => page.slug).join(', ');
    throw new Error(`Páginas legales sin publicar. Textos sin aprobar: ${slugs}.`);
  }
  const unfinished = Object.entries(files).flatMap(([path, file]) =>
    file.rawContent().includes('pendiente]') ? [path] : [],
  );
  if (unfinished.length > 0) {
    throw new Error(`Páginas legales sin publicar. Con algo pendiente: ${unfinished.join(', ')}.`);
  }
}

/** `true` si lo que se enseña es un borrador: lleva un aviso y nunca se indexa. */
export const LEGAL_DRAFT = MODE === 'draft';

/** Las páginas que se generan: ninguna mientras estén ocultas. */
export const LEGAL_PAGES: readonly LegalPage[] = MODE === 'hidden' ? [] : pages;

/** Los datos del titular. En un borrador, lo que falta se ve como pendiente. */
export const LEGAL_OWNER = {
  name: OWNER.name ?? '[nombre del titular, pendiente]',
  taxId: OWNER.taxId ?? '[NIF, pendiente]',
  address: OWNER.address ?? '[dirección, pendiente]',
  email: OWNER.email,
};
