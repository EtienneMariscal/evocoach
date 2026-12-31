/// <reference types="node" />
import fs from 'node:fs';
import path from 'node:path';

import { parse } from 'yaml';

import { inspect, MIN_TARGET_DP, nameOf, parseDump, type UiNode } from '../e2e/a11y/inspect';
import { JOBS, NOT_VISITED } from '../e2e/a11y/routes';
import { size } from '../src/ui/theme/tokens';

const ROOT = path.join(__dirname, '..');

type Attributes = Partial<
  Record<'class' | 'resource-id' | 'text' | 'content-desc' | 'clickable' | 'scrollable', string>
> & { bounds: string };

const node = (attributes: Attributes, ...children: string[]): string => {
  const written = Object.entries(attributes)
    .map(([name, value]) => `${name}="${value}"`)
    .join(' ');
  return children.length === 0
    ? `<node index="0" ${written} />`
    : `<node index="0" ${written}>${children.join('')}</node>`;
};
/** Un volcado como el de Android: una pantalla de 400 × 800 px y, detrás, la frase con la que acaba `uiautomator`. */
const dump = (...children: string[]): string =>
  `<?xml version='1.0' encoding='UTF-8' standalone='yes' ?><hierarchy rotation="0">${node(
    { class: 'android.widget.FrameLayout', bounds: '[0,0][400,800]' },
    ...children,
  )}</hierarchy>UI hierchary dumped to: /dev/tty`;
const button = (attributes: Partial<Attributes>, ...children: string[]): string =>
  node(
    {
      class: 'android.widget.Button',
      clickable: 'true',
      'content-desc': 'Guardar',
      bounds: '[20,100][380,150]',
      ...attributes,
    },
    ...children,
  );
const label = (text: string, bounds = '[30,110][200,140]'): string =>
  node({ class: 'android.widget.TextView', text, bounds });
/** Los problemas con un píxel por dp, que deja los números de las pruebas a la vista. */
const kinds = (...children: string[]): string[] =>
  inspect(parseDump(dump(...children)), 1).map((problem) => problem.kind);

describe('la revisión de accesibilidad (e2e/a11y)', () => {
  describe('leer el árbol de Android', () => {
    it('conserva quién va dentro de quién y descifra los textos', () => {
      const root = parseDump(
        dump(
          button(
            { 'content-desc': 'Quitar &quot;Pan &amp; aceite&quot;&#10;2 &gt; 1' },
            label('a'),
          ),
          label('b'),
        ),
      );
      const screen = root.children[0] as UiNode;
      expect(screen.children.map((child) => child.type)).toEqual(['Button', 'TextView']);
      expect(screen.children[0]).toMatchObject({
        description: 'Quitar "Pan & aceite"\n2 > 1',
        clickable: true,
        bounds: { left: 20, top: 100, right: 380, bottom: 150 },
      });
      expect(screen.children[0]?.children.map((child) => child.text)).toEqual(['a']);
    });

    it('un «>» dentro de un texto no corta el nodo', () => {
      const root = parseDump(dump(label('5 > 3'), label('fin')));
      expect(root.children[0]?.children.map((child) => child.text)).toEqual(['5 > 3', 'fin']);
    });

    it('un volcado sin pantalla es un fallo, no una pantalla sin problemas', () => {
      expect(() => parseDump('ERROR: could not get idle state.')).toThrow(/ninguna pantalla/);
    });
  });

  describe('el nombre de un control', () => {
    const named = (xml: string): string =>
      nameOf(parseDump(dump(xml)).children[0]?.children[0] as UiNode);

    it('es su descripción y, si no tiene, los textos que lleva dentro', () => {
      expect(named(button({}, label('otro')))).toBe('Guardar');
      expect(named(button({ 'content-desc': '' }, label('uno'), label('dos')))).toBe('uno, dos');
    });

    it('lo escrito en un campo no es su nombre', () => {
      expect(
        named(button({ class: 'android.widget.EditText', 'content-desc': '', text: 'Marta' })),
      ).toBe('');
      expect(named(button({ 'content-desc': '', text: 'Aceptar' }))).toBe('Aceptar');
    });
  });

  describe('lo que da por malo', () => {
    it('un control con nombre, de buen tamaño y dentro de la pantalla no tiene problemas', () => {
      expect(kinds(button({}, label('Guardar')))).toEqual([]);
    });

    it('un control sin nombre', () => {
      expect(kinds(button({ 'content-desc': ' ' }))).toEqual(['no-name']);
    });

    it('un control de menos de 48 dp de alto o de ancho, con un píxel de margen por el redondeo', () => {
      expect(kinds(button({ bounds: '[20,100][380,146]' }))).toEqual(['small-target']);
      expect(kinds(button({ bounds: '[20,100][66,150]' }))).toEqual(['small-target']);
      expect(kinds(button({ bounds: '[20,100][380,147]' }))).toEqual([]);
    });

    it('mide en dp, no en píxeles', () => {
      const root = parseDump(dump(button({ bounds: '[20,100][380,200]' })));
      expect(inspect(root, 2)).toEqual([]);
      expect(inspect(root, 2.5)).toEqual([
        { kind: 'small-target', what: 'Button «Guardar»', detail: '144 × 40 dp' },
      ]);
    });

    it('un texto a la vista que el nombre del control no dice', () => {
      expect(kinds(button({ 'content-desc': 'Pan' }, label('Pan'), label('Propio')))).toEqual([
        'unread-text',
      ]);
      // Los signos, las mayúsculas y las tildes no cuentan: «↑» no se lee y «Calorías» es «calorias».
      expect(
        kinds(button({ 'content-desc': 'subir calorias' }, label('↑'), label('Calorías'))),
      ).toEqual([]);
    });

    it('las iniciales de un avatar no tienen que leerse: el nombre ya está', () => {
      const avatar = (id: string) =>
        button(
          { 'content-desc': 'Marta Gil' },
          node({ 'resource-id': id, bounds: '[25,110][60,140]' }, label('MG')),
        );
      expect(kinds(avatar('avatar'))).toEqual([]);
      expect(kinds(avatar('otra-cosa'))).toEqual(['unread-text']);
    });

    it('lo escrito en un campo no tiene que estar en su nombre', () => {
      expect(
        kinds(
          button({ class: 'android.widget.EditText', 'content-desc': 'Correo', text: 'a@b.es' }),
        ),
      ).toEqual([]);
    });

    it('dos controles a la vista con el mismo nombre', () => {
      expect(kinds(button({}), button({ bounds: '[20,200][380,250]' }))).toEqual(['repeated-name']);
    });

    it('un texto que llega al borde de la pantalla', () => {
      expect(kinds(label('Muy largo', '[30,110][400,140]'))).toEqual(['cut-off']);
      expect(kinds(label('Muy largo', '[0,110][300,140]'))).toEqual(['cut-off']);
    });

    it('una palabra partida en varios renglones, porque no le queda sitio', () => {
      expect(kinds(label('Comida', '[30,110][60,240]'))).toEqual(['squeezed']);
      // Un texto largo puede ocupar muchos renglones: uno por palabra es lo más que se admite.
      expect(kinds(label('Total de la comida', '[30,110][60,240]'))).toEqual([]);
      expect(kinds(label('Comida', '[30,110][200,172]'))).toEqual([]);
      expect(kinds(label('✓', '[30,110][60,140]'))).toEqual([]);
      // En dp: en una pantalla de tres píxeles por dp, ese alto es un solo renglón.
      expect(inspect(parseDump(dump(label('Comida', '[30,110][60,240]'))), 3)).toEqual([]);
    });

    it('el texto de una casilla o una opción que va en su pista no cuenta: el volcado no la trae', () => {
      for (const type of ['CheckBox', 'RadioButton']) {
        expect(
          kinds(button({ class: `android.widget.${type}` }, label('Guardar'), label('Por qué'))),
        ).toEqual([]);
      }
    });

    it('lo que Android deja fuera de la pantalla, con un hueco vacío, no se mira', () => {
      expect(kinds(button({ 'content-desc': '', bounds: '[0,0][0,0]' }))).toEqual([]);
      expect(kinds(label('Lejos', '[400,800][400,800]'))).toEqual([]);
    });

    it('lo que llega al final de la pantalla está a medias; lo que empieza arriba del todo, no', () => {
      expect(kinds(button({ 'content-desc': '', bounds: '[20,770][380,800]' }))).toEqual([]);
      expect(kinds(button({ 'content-desc': '', bounds: '[20,0][380,50]' }))).toEqual(['no-name']);
    });

    it('lo que asoma a medias por el borde de una lista se mira cuando se ve entero', () => {
      const list = (inner: string): string =>
        node({ class: 'ScrollView', scrollable: 'true', bounds: '[0,80][400,700]' }, inner);
      expect(kinds(list(button({ 'content-desc': '', bounds: '[20,680][380,700]' })))).toEqual([]);
      expect(kinds(list(button({ 'content-desc': '', bounds: '[20,80][380,100]' })))).toEqual([]);
      expect(kinds(list(button({ 'content-desc': '', bounds: '[20,81][380,130]' })))).toEqual([
        'no-name',
      ]);
    });
  });

  it('pide el mismo tamaño que el sistema de diseño', () => {
    expect(MIN_TARGET_DP).toBe(size.touchTarget.min);
  });

  it('el workflow lanza cada parte de la app con los dos tamaños', () => {
    const { jobs } = parse(
      fs.readFileSync(path.join(ROOT, '.github/workflows/e2e.yml'), 'utf8'),
    ) as { jobs: { flow: { strategy: { matrix: { flow: string[] } } } } };
    expect(
      jobs.flow.strategy.matrix.flow.filter((name) => name.startsWith('a11y-')).sort(),
    ).toEqual(
      Object.keys(JOBS)
        .flatMap((job) => [`a11y-${job}-normal`, `a11y-${job}-large`])
        .sort(),
    );
  });

  it('pasa por todas las pantallas: una ruta nueva se añade a `routes.ts`', () => {
    const app = path.join(ROOT, 'src/app');
    const routes = fs
      .readdirSync(app, { recursive: true, encoding: 'utf8' })
      .map((file) => file.replaceAll('\\', '/'))
      .filter((file) => file.endsWith('.tsx') && !file.endsWith('_layout.tsx'))
      .map((file) => file.replace(/\.tsx$/, ''));
    const visited = Object.values(JOBS).flatMap((zones) =>
      zones.flatMap((zone) => zone.visits.map((visit) => visit.route)),
    );
    expect([...new Set([...visited, ...NOT_VISITED])].sort()).toEqual(routes.sort());
  });
});
