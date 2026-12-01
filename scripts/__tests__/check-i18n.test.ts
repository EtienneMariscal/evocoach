/// <reference types="node" />
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { checkI18n, normalizeKey } from '../check-i18n.cjs';

/** Monta un proyecto de juguete: `locales` por idioma y fichero, y `fuentes` por ruta. */
function makeProject(
  locales: Record<string, Record<string, object>>,
  sources: Record<string, string>,
): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'i18n-check-'));
  for (const [language, namespaces] of Object.entries(locales)) {
    for (const [ns, content] of Object.entries(namespaces)) {
      const dir = path.join(root, 'src/core/i18n/locales', language);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, `${ns}.json`), JSON.stringify(content));
    }
  }
  for (const [file, text] of Object.entries(sources)) {
    const full = path.join(root, 'src', file);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, text);
  }
  return root;
}

const errorsOf = (root: string) => checkI18n({ root }).errors;

describe('normalizeKey', () => {
  it('quita el sufijo de plural y nada más', () => {
    expect(normalizeKey('comidas_one')).toBe('comidas');
    expect(normalizeKey('comidas_other')).toBe('comidas');
    expect(normalizeKey('comidas_few')).toBe('comidas');
    expect(normalizeKey('meal.items_many')).toBe('meal.items');
    expect(normalizeKey('anyone')).toBe('anyone');
    expect(normalizeKey('save_all')).toBe('save_all');
  });
});

describe('checkI18n', () => {
  it('un proyecto en orden no da errores', () => {
    const root = makeProject(
      { es: { common: { appName: 'x', actions: { save: 'Guardar' } } } },
      { 'a.tsx': "t('appName'); t('common:actions.save');" },
    );

    expect(checkI18n({ root })).toEqual({ errors: [], used: 2, defined: 2 });
  });

  it('una clave usada que no existe es un faltante, con el fichero donde se usa', () => {
    const root = makeProject(
      { es: { common: { appName: 'x' } } },
      { 'a.tsx': "t('appName'); t('common:otra');" },
    );

    const errors = errorsOf(root);

    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatch(/faltante: «common:otra» se usa en .*a\.tsx/);
  });

  it('una clave definida y sin uso es una huérfana', () => {
    const root = makeProject(
      { es: { common: { appName: 'x', muerta: 'y' } } },
      { 'a.tsx': "t('appName');" },
    );

    expect(errorsOf(root)).toEqual([expect.stringMatching(/huérfana: «common:muerta»/)]);
  });

  it('entiende i18nKey y las comillas simples, dobles y de plantilla sin interpolar', () => {
    const root = makeProject(
      { es: { common: { a: '1', b: '2', c: '3' } } },
      { 'a.tsx': 't("a"); t(`b`); <Trans i18nKey=\'c\' />; <Trans i18nKey="c" />' },
    );

    expect(errorsOf(root)).toEqual([]);
  });

  it('los plurales cuentan como la clave base', () => {
    const root = makeProject(
      { es: { common: { comidas_one: '{{count}} comida', comidas_other: '{{count}} comidas' } } },
      { 'a.tsx': "t('comidas', { count: n });" },
    );

    expect(errorsOf(root)).toEqual([]);
  });

  it('los espacios de nombres dinámicos (errors:) no cuentan como huérfanos', () => {
    const root = makeProject(
      { es: { common: { appName: 'x' }, errors: { network: 'Sin red' } } },
      { 'a.tsx': "t('appName'); t(`errors:${code}`);" },
    );

    expect(errorsOf(root)).toEqual([]);
  });

  it('una clave usada solo en pruebas no cuenta como usada', () => {
    const root = makeProject(
      { es: { common: { appName: 'x', soloTest: 'y' } } },
      {
        'a.tsx': "t('appName');",
        '__tests__/a.test.tsx': "t('soloTest');",
        'b.test.ts': "t('soloTest');",
      },
    );

    expect(errorsOf(root)).toEqual([expect.stringMatching(/huérfana: «common:soloTest»/)]);
  });

  it('un texto vacío es un error', () => {
    const root = makeProject({ es: { common: { appName: '   ' } } }, { 'a.tsx': "t('appName');" });

    expect(errorsOf(root)).toEqual([expect.stringMatching(/vacía: «common:appName»/)]);
  });

  it('otro idioma tiene que tener las mismas claves: faltantes, sobrantes y vacías', () => {
    const root = makeProject(
      {
        es: { common: { a: '1', b: '2' } },
        ca: { common: { a: '1', extra: '3', b: '' } },
      },
      { 'a.tsx': "t('a'); t('b');" },
    );

    const errors = errorsOf(root);

    expect(errors).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/paridad: «common:extra» está en ca y no en es/),
        expect.stringMatching(/vacía: «common:b» \(ca\)/),
      ]),
    );
    expect(errors).toHaveLength(2);
  });

  it('un idioma al que le falta un fichero entero tiene faltantes', () => {
    const root = makeProject(
      { es: { common: { a: '1' }, errors: { x: 'y' } }, ca: { common: { a: '1' } } },
      { 'a.tsx': "t('a'); t(`errors:${c}`);" },
    );

    expect(errorsOf(root)).toEqual([expect.stringMatching(/paridad: «errors:x» falta en ca/)]);
  });

  it('el plural de otro idioma puede tener formas distintas', () => {
    const root = makeProject(
      {
        es: { common: { n_one: 'uno', n_other: 'otros' } },
        pl: { common: { n_one: 'a', n_few: 'b', n_many: 'c', n_other: 'd' } },
      },
      { 'a.tsx': "t('n', { count });" },
    );

    expect(errorsOf(root)).toEqual([]);
  });

  it('sin textos del idioma base, avisa en vez de dar el visto bueno', () => {
    const root = makeProject({}, { 'a.tsx': "t('a');" });
    fs.mkdirSync(path.join(root, 'src/core/i18n/locales'), { recursive: true });

    expect(errorsOf(root)).toEqual([expect.stringMatching(/No hay textos del idioma base/)]);
  });
});

describe('la línea de comandos', () => {
  const script = path.resolve(__dirname, '../check-i18n.cjs');
  const run = (cwd: string) => spawnSync(process.execPath, [script], { cwd, encoding: 'utf8' });

  it('termina con 0 y resume cuando todo está en orden', () => {
    const root = makeProject({ es: { common: { appName: 'x' } } }, { 'a.tsx': "t('appName');" });

    const result = run(root);

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('1 claves definidas, 1 usadas');
  });

  it('termina con 1 y lista los problemas cuando hay claves faltantes o huérfanas', () => {
    const root = makeProject(
      { es: { common: { appName: 'x', muerta: 'y' } } },
      { 'a.tsx': "t('appName'); t('otra');" },
    );

    const result = run(root);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('2 problema(s)');
    expect(result.stderr).toContain('faltante');
    expect(result.stderr).toContain('huérfana');
  });
});

describe('el proyecto real', () => {
  it('no tiene claves faltantes, huérfanas ni vacías', () => {
    expect(checkI18n({ root: path.resolve(__dirname, '../..') }).errors).toEqual([]);
  });
});
