/**
 * Búsqueda estática de un `testID` en el código fuente (la usa la prueba de los flujos de Maestro, ADR 0025). Es una
 * comprobación aproximada de texto, no un análisis del código: reconoce los `testID` literales y los de plantilla.
 */

const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Un hueco que parece un índice (`index`, `idx`, `i`, `n`…): solo entonces un número cualquiera es un valor posible. */
const INDEX_LIKE = /^(?:i|n|pos|position)$|index|idx/i;

/** Índice del carácter de cierre de un texto entre comillas que empieza en `start` (o el final del texto). */
function endOfString(text: string, start: number): number {
  const quote = text.charAt(start);
  let index = start + 1;
  while (index < text.length && text.charAt(index) !== quote) {
    index += text.charAt(index) === '\\' ? 2 : 1;
  }
  return index;
}

/** Índice del `}` que cierra un `${` cuyo contenido empieza en `from` (o el final); no cuenta las llaves de los textos. */
function endOfHole(text: string, from: number): number {
  let depth = 1;
  let index = from;
  while (index < text.length) {
    const char = text.charAt(index);
    if (char === "'" || char === '"') {
      index = endOfString(text, index);
    } else if (char === '{') {
      depth += 1;
    } else if (char === '}') {
      depth -= 1;
      if (depth === 0) {
        return index;
      }
    }
    index += 1;
  }
  return text.length;
}

/** Las partes fijas de una plantilla y las expresiones de sus huecos `${…}` (que pueden llevar llaves y textos dentro). */
function splitTemplate(template: string): { fixed: string[]; holes: string[] } {
  const fixed: string[] = [];
  const holes: string[] = [];
  let current = '';
  let index = 0;
  while (index < template.length) {
    if (template.startsWith('${', index)) {
      const end = endOfHole(template, index + 2);
      fixed.push(current);
      holes.push(template.slice(index + 2, end));
      current = '';
      index = end + 1;
    } else {
      current += template.charAt(index);
      index += 1;
    }
  }
  fixed.push(current);
  return { fixed, holes };
}

/** El contenido de cada `testID={`…`}` de `source`; un `${…}` puede llevar dentro otra plantilla con sus propias comillas. */
function templateTestIds(source: string): string[] {
  const opening = 'testID={`';
  const templates: string[] = [];
  let from = source.indexOf(opening);
  while (from !== -1) {
    const start = from + opening.length;
    let end = start;
    while (end < source.length && source.charAt(end) !== '`') {
      end = source.startsWith('${', end) ? endOfHole(source, end + 2) + 1 : end + 1;
    }
    if (source.charAt(end + 1) === '}') {
      templates.push(source.slice(start, end));
    }
    from = source.indexOf(opening, Math.max(end, start));
  }
  return templates;
}

/**
 * Si `source` declara un `testID` con ese `id`: literal (`"x"`, `'x'`, `{'x'}`) o plantilla (`{`consent-${purpose}`}`). También el
 * de un botón de pestaña, que no es un atributo sino una opción de pantalla (`tabBarButtonTestID: 'tab-clients'`, solo literal).
 * Una plantilla sin letras ni cifras fijas (`{`${id}`}`, `{`${a}-${b}`}`) no cuenta: casaría con todos los ids (o con casi todos).
 * Con VARIOS huecos basta con la parte fija.
 * Con UN solo hueco, su valor tiene que aparecer entre comillas en algún sitio de `source` (`'terms'`), así `consent-termz` no
 * vale; si el hueco parece un índice (`${index}`), vale también cualquier número (`fila-0`). Es aproximada: busca en todo
 * `source`, no en el fichero del `testID`.
 */
export function hasTestId(source: string, id: string): boolean {
  if (
    [
      `testID="${id}"`,
      `testID='${id}'`,
      `testID={'${id}'}`,
      `tabBarButtonTestID: '${id}'`,
      `tabBarButtonTestID: "${id}"`,
    ].some((form) => source.includes(form))
  ) {
    return true;
  }
  return templateTestIds(source).some((template) => {
    const { fixed, holes } = splitTemplate(template);
    if (fixed.every((part) => !/[\p{L}\p{N}]/u.test(part))) {
      return false;
    }
    const match = new RegExp(`^${fixed.map(escapeRegExp).join('(.+)')}$`).exec(id);
    if (match === null) {
      return false;
    }
    const [, value = ''] = match;
    const [expression = ''] = holes;
    return (
      holes.length !== 1 ||
      (INDEX_LIKE.test(expression.trim()) && /^\d+$/.test(value)) ||
      source.includes(`'${value}'`) ||
      source.includes(`"${value}"`)
    );
  });
}
