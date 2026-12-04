import { formatDecimal } from '../format-number';

describe('formatDecimal', () => {
  it('usa la coma decimal en español y no rellena con ceros', () => {
    expect(formatDecimal(1.1)).toBe('1,1');
    expect(formatDecimal(22.8)).toBe('22,8');
    expect(formatDecimal(89)).toBe('89');
    expect(formatDecimal(0)).toBe('0');
    expect(formatDecimal(0.3)).toBe('0,3');
  });

  it('redondea a los decimales pedidos, con el empate hacia arriba', () => {
    expect(formatDecimal(1.2345)).toBe('1,23');
    expect(formatDecimal(0.005)).toBe('0,01');
    expect(formatDecimal(2.5, 0)).toBe('3');
    expect(formatDecimal(1.25, 1)).toBe('1,3');
  });

  it('no agrupa los miles de cuatro cifras (1000 kcal, 5000 g)', () => {
    expect(formatDecimal(1000)).toBe('1000');
    expect(formatDecimal(5000.5)).toBe('5000,5');
  });

  it('un valor que no es un número finito es la cadena vacía', () => {
    expect(formatDecimal(Number.NaN)).toBe('');
    expect(formatDecimal(Number.POSITIVE_INFINITY)).toBe('');
  });

  it('con un idioma que el motor no conoce no lanza y escribe con punto', () => {
    expect(formatDecimal(1.5, 2, 'no-es-un-idioma-' + 'x'.repeat(40))).toBe('1.5');
  });
});
