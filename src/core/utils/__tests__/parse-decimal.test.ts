import { parseDecimal } from '../parse-decimal';

describe('parseDecimal', () => {
  it('acepta la coma y el punto como separador decimal', () => {
    expect(parseDecimal('72,5')).toBe(72.5);
    expect(parseDecimal('72.5')).toBe(72.5);
    expect(parseDecimal('0,05')).toBe(0.05);
  });

  it('acepta enteros, con ceros a la izquierda y con espacios en los extremos', () => {
    expect(parseDecimal('72')).toBe(72);
    expect(parseDecimal('007')).toBe(7);
    expect(parseDecimal('  3,2  ')).toBe(3.2);
    expect(parseDecimal('0')).toBe(0);
  });

  it('acepta un separador al principio o al final mientras se escribe', () => {
    expect(parseDecimal(',5')).toBe(0.5);
    expect(parseDecimal('.5')).toBe(0.5);
    expect(parseDecimal('72,')).toBe(72);
    expect(parseDecimal('72.')).toBe(72);
  });

  it.each([
    '',
    '   ',
    ',',
    '.',
    'abc',
    '12a',
    '1,2,3',
    '1.2.3',
    '1.000,5',
    '1,000.5',
    '-5',
    '+5',
    '1e3',
    '7 2',
    '0x10',
    'Infinity',
    'NaN',
  ])('rechaza «%s»', (text) => {
    expect(parseDecimal(text)).toBeNull();
  });

  it('rechaza lo que no cabe en un número', () => {
    expect(parseDecimal('9'.repeat(400))).toBeNull();
    expect(parseDecimal('9'.repeat(400), 2)).toBeNull();
  });

  it('sin tope de decimales no redondea', () => {
    expect(parseDecimal('1,23456')).toBe(1.23456);
  });

  describe('con tope de decimales redondea como numeric de PostgreSQL (empate hacia arriba)', () => {
    it.each([
      ['72,555', 72.56],
      ['72,554', 72.55],
      ['1,005', 1.01],
      ['0,005', 0.01],
      ['0,004', 0],
      ['100,005', 100.01],
      ['99,995', 100],
      ['8,345', 8.35],
      ['2,675', 2.68],
      ['0,1', 0.1],
      ['72', 72],
    ])('%s con 2 decimales es %s', (text, expected) => {
      expect(parseDecimal(text, 2)).toBe(expected);
    });

    it('con 0 decimales redondea al entero', () => {
      expect(parseDecimal('2,5', 0)).toBe(3);
      expect(parseDecimal('2,4', 0)).toBe(2);
    });

    it('un exponente de 1e-7 no rompe el redondeo (no pasa por el texto del número)', () => {
      expect(parseDecimal('0,0000001', 2)).toBe(0);
    });
  });
});
