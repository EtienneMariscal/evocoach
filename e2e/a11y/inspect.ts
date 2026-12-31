// Lo que se mira en cada pantalla (T10.1, ADR 0099): recibe el árbol que `uiautomator dump` saca de Android, el mismo del que lee TalkBack, y dice qué
// está mal. Sin adb ni ficheros: lo prueba `__tests__/a11y-audit.test.ts`.

export type Rect = { left: number; top: number; right: number; bottom: number };

export type UiNode = {
  type: string;
  id: string;
  text: string;
  description: string;
  clickable: boolean;
  scrollable: boolean;
  bounds: Rect;
  children: UiNode[];
};

export type ProblemKind =
  /** Un control que el lector de pantalla no sabe nombrar. */
  | 'no-name'
  /** Un control de menos de 48 dp. */
  | 'small-target'
  /** Texto a la vista dentro de un control que su nombre no dice: con el lector de pantalla no existe. */
  | 'unread-text'
  /** Dos controles a la vista con el mismo nombre: con el lector de pantalla no se distinguen. */
  | 'repeated-name'
  /** Un texto que llega al borde de la pantalla: se sale. */
  | 'cut-off'
  /** Un texto con más renglones que palabras: no le queda sitio y se parte por cualquier letra. */
  | 'squeezed';

export type Problem = { kind: ProblemKind; what: string; detail: string };

/** Lo mínimo que mide un control (`theme.size.touchTarget.min`), en dp. */
export const MIN_TARGET_DP = 48;

/** Lo más alto que es un renglón de la app, en dp: el de `display` con la letra al máximo. */
const MAX_LINE_DP = 62;

/** La pista de una casilla o una opción (su explicación) la lee TalkBack, pero el volcado de Android no la trae: ahí no se puede juzgar. */
const WITH_HINT = ['CheckBox', 'RadioButton'];

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

const decode = (value: string): string =>
  value.replace(/&(?:#(\d+)|(\w+));/g, (whole, code: string | undefined, name: string) =>
    code === undefined ? (ENTITIES[name] ?? whole) : String.fromCodePoint(Number(code)),
  );

function toNode(attributes: string): UiNode {
  const read = (name: string): string =>
    decode(new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(attributes)?.[1] ?? '');
  const [left = 0, top = 0, right = 0, bottom = 0] = (read('bounds').match(/-?\d+/g) ?? []).map(
    Number,
  );
  return {
    type: read('class').replace(/^.*\./, ''),
    id: read('resource-id'),
    text: read('text'),
    description: read('content-desc'),
    clickable: read('clickable') === 'true',
    scrollable: read('scrollable') === 'true',
    bounds: { left, top, right, bottom },
    children: [],
  };
}

/** El árbol de un volcado de `uiautomator dump`. Falla si no hay ninguno: una lectura vacía no es una pantalla sin problemas. */
export function parseDump(xml: string): UiNode {
  const root = toNode('');
  const open: UiNode[] = [root];
  for (const [, attributes = '', selfClosed] of xml.matchAll(
    /<node\s((?:[^">]|"[^"]*")*?)(\/)?>|<\/node>/g,
  )) {
    if (attributes === '') {
      open.pop();
      continue;
    }
    const node = toNode(attributes);
    open[open.length - 1]?.children.push(node);
    if (selfClosed === undefined) {
      open.push(node);
    }
  }
  if (root.children.length === 0) {
    throw new Error('El volcado no trae ninguna pantalla');
  }
  return root;
}

export const flatten = (node: UiNode): UiNode[] => [node, ...node.children.flatMap(flatten)];

/** Los textos que se ven dentro. Las iniciales de `Avatar` no cuentan: son un dibujo, y el nombre entero va al lado. */
const textsIn = (node: UiNode): string[] =>
  node.id === 'avatar'
    ? []
    : [node.text, ...node.children.flatMap(textsIn)].filter((text) => text.trim() !== '');

/** Cómo llama el lector de pantalla a un control: su descripción o, si no tiene, los textos que lleva dentro. */
export const nameOf = (node: UiNode): string =>
  node.description.trim() ||
  flatten(node)
    .slice(1)
    .map((inner) => inner.description.trim() || inner.text.trim())
    .filter((text) => text !== '')
    .join(', ') ||
  // Lo escrito en un campo no es su nombre.
  (node.type === 'EditText' ? '' : node.text.trim());

/** Para comparar lo que se ve con lo que se oye: sin mayúsculas, tildes, signos ni espacios de más. */
const words = (text: string): string[] =>
  text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word !== '');

const height = ({ top, bottom }: Rect) => bottom - top;
const width = ({ left, right }: Rect) => right - left;

/** Los problemas de lo que hay ahora mismo en la pantalla. `density` son los píxeles por dp. */
export function inspect(root: UiNode, density: number): Problem[] {
  const problems: Problem[] = [];
  const screen = root.children[0]?.bounds ?? root.bounds;
  const names = new Map<string, number>();

  const visit = (node: UiNode, clip: Rect): void => {
    const { bounds } = node;
    // Android da un hueco vacío a lo que está fuera de la pantalla.
    const seen = width(bounds) > 0 && height(bounds) > 0;
    const label = nameOf(node);
    const what = node.id === '' ? `${node.type} «${label}»` : `${node.id} «${label}»`;
    // Lo que asoma por el borde de una lista está a medias: se mira entero cuando se desplaza hasta él.
    const whole = bounds.top > clip.top && bounds.bottom < clip.bottom;
    if (node.clickable && seen && whole) {
      if (label === '') {
        problems.push({ kind: 'no-name', what, detail: node.type });
      } else {
        names.set(label, (names.get(label) ?? 0) + 1);
      }
      const [dpWide, dpHigh] = [width(bounds) / density, height(bounds) / density];
      // Un píxel de margen: los dp se redondean a píxeles enteros.
      if (Math.min(dpWide, dpHigh) + 1 / density < MIN_TARGET_DP) {
        const detail = `${dpWide.toFixed(0)} × ${dpHigh.toFixed(0)} dp`;
        problems.push({ kind: 'small-target', what, detail });
      }
      if (node.description !== '' && !['EditText', ...WITH_HINT].includes(node.type)) {
        const heard = new Set(words(node.description));
        const unread = textsIn(node).filter((text) => words(text).some((word) => !heard.has(word)));
        if (unread.length > 0) {
          problems.push({ kind: 'unread-text', what, detail: unread.join(' · ') });
        }
      }
    }
    if (node.text !== '' && seen && (bounds.right >= screen.right || bounds.left <= screen.left)) {
      problems.push({ kind: 'cut-off', what, detail: node.text });
    }
    if (
      node.type === 'TextView' &&
      height(bounds) / density > MAX_LINE_DP * Math.max(1, words(node.text).length)
    ) {
      problems.push({ kind: 'squeezed', what, detail: node.text });
    }
    for (const child of node.children) {
      visit(child, node.scrollable ? bounds : clip);
    }
  };
  for (const child of root.children) {
    // Por abajo, `uiautomator` corta la pantalla antes de la barra del sistema: lo que llega ahí tampoco se ve entero.
    visit(child, { ...child.bounds, top: -1 });
  }
  for (const [name, times] of names) {
    if (times > 1) {
      problems.push({ kind: 'repeated-name', what: `«${name}»`, detail: `${times} veces` });
    }
  }
  return problems;
}
