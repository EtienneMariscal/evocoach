import { isVisibleText, lengthOf } from '../text';

describe('lengthOf', () => {
  it('cuenta caracteres, no unidades UTF-16 (como `char_length` de la base)', () => {
    expect(lengthOf('')).toBe(0);
    expect(lengthOf('hola')).toBe(4);
    expect(lengthOf('á')).toBe(1);
    expect(lengthOf('🙂')).toBe(1);
    expect(lengthOf('a🙂b')).toBe(3);
  });
});

describe('isVisibleText', () => {
  it.each(['a', 'Todo bien', '  hola  ', '1', '.', 'ñ', '🙂', 'a​b', ' x'])(
    'un texto con algo que se ve (%j) es visible',
    (text) => {
      expect(isVisibleText(text)).toBe(true);
    },
  );

  it.each(['', ' ', '   ', '\t', '\n', '\r\n', ' \t\n '])(
    'un texto vacío o solo de espacios (%j) no lo es',
    (text) => {
      expect(isVisibleText(text)).toBe(false);
    },
  );

  // Cada rango que la base de datos no cuenta como texto, por su primer y último carácter.
  it.each([
    ['espacio duro', 0x00a0, 0x00a0],
    ['guion blando', 0x00ad, 0x00ad],
    ['relleno combinante', 0x034f, 0x034f],
    ['marca de letra árabe', 0x061c, 0x061c],
    ['espacio ogham', 0x1680, 0x1680],
    ['separador mongol', 0x180e, 0x180e],
    ['espacios y marcas de anchura cero', 0x2000, 0x200f],
    ['separadores de línea y de párrafo, y marcas de dirección', 0x2028, 0x202f],
    ['espacio medio matemático y operadores invisibles', 0x205f, 0x2064],
    ['aislantes de dirección', 0x2066, 0x2069],
    ['braille vacío', 0x2800, 0x2800],
    ['espacio ideográfico', 0x3000, 0x3000],
    ['relleno de hangul', 0x3164, 0x3164],
    ['marca de orden de bytes', 0xfeff, 0xfeff],
    ['relleno de hangul de media anchura', 0xffa0, 0xffa0],
  ])('%s no se ve (de U+%s a U+%s)', (_name, from, to) => {
    for (const code of [from, to]) {
      const char = String.fromCodePoint(code);
      expect(isVisibleText(char)).toBe(false);
      expect(isVisibleText(`${char}${char} `)).toBe(false);
    }
  });

  it.each([
    [
      'justo antes de cada rango',
      [0x00a1, 0x00ae, 0x034e, 0x0350, 0x061d, 0x1681, 0x180f, 0x2010, 0x2027],
    ],
    [
      'justo después de cada rango',
      [0x2030, 0x205e, 0x2065, 0x206a, 0x2801, 0x3001, 0x3165, 0xfe00, 0xffa1],
    ],
  ])('un carácter %s sí se ve', (_name, codes) => {
    for (const code of codes) {
      expect(isVisibleText(String.fromCodePoint(code))).toBe(true);
    }
  });

  it('basta un carácter que se vea entre muchos que no', () => {
    expect(isVisibleText(' ​ 　x﻿')).toBe(true);
    expect(isVisibleText(' ​ 　﻿')).toBe(false);
  });
});
