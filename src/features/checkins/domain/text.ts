/** Los caracteres, no las unidades UTF-16: así cuenta `char_length` en la base de datos. */
export const lengthOf = (text: string) => [...text].length;

/**
 * Los caracteres que `private.is_visible_text` (migración del catálogo) no cuenta como texto además de los espacios: el espacio
 * duro, el guion blando, rellenos invisibles, marcas de dirección, anchura cero, el braille vacío, el espacio ideográfico y los
 * rellenos de hangul. Por código de carácter y no con una expresión regular: los invisibles no se pueden escribir en el fuente sin
 * que se pierdan.
 */
const INVISIBLE_RANGES: readonly (readonly [number, number])[] = [
  [0x00a0, 0x00a0],
  [0x00ad, 0x00ad],
  [0x034f, 0x034f],
  [0x061c, 0x061c],
  [0x1680, 0x1680],
  [0x180e, 0x180e],
  [0x2000, 0x200f],
  [0x2028, 0x202f],
  [0x205f, 0x2064],
  [0x2066, 0x2069],
  [0x2800, 0x2800],
  [0x3000, 0x3000],
  [0x3164, 0x3164],
  [0xfeff, 0xfeff],
  [0xffa0, 0xffa0],
];

const WHITESPACE = /^\s$/u;

/**
 * ¿Tiene `text` algún carácter que se vea? Lo mismo que exige la base de datos a una respuesta de texto: uno de solo espacios o de
 * caracteres invisibles no es una respuesta. Se comprueba aquí para no mandar a la cola una respuesta que el servidor rechazaría
 * de forma definitiva (la base de datos sigue siendo la que manda).
 */
export function isVisibleText(text: string): boolean {
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    if (
      !WHITESPACE.test(char) &&
      !INVISIBLE_RANGES.some(([from, to]) => code >= from && code <= to)
    ) {
      return true;
    }
  }
  return false;
}
