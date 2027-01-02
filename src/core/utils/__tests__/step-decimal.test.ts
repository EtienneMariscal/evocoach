import { stepDecimal } from '../step-decimal';

describe('stepDecimal', () => {
  it.each([
    ['72,4', 1, 0.1, '72,5'],
    ['72.4', -1, 0.1, '72,3'],
    ['72,9', 1, 0.1, '73,0'],
    ['73,0', 1, 0.1, '73,1'],
    ['72,45', 1, 0.1, '72,55'],
    ['72', -1, 0.1, '71,9'],
    ['0,2', 1, 0.1, '0,3'],
    ['7', 1, 1, '8'],
    ['10', -1, 1, '9'],
    [' 7, ', 1, 1, '8'],
  ] as const)('%s con paso %d de %d queda en %s', (text, direction, step, expected) => {
    expect(stepDecimal(text, direction, { step })).toBe(expected);
  });

  it('no se sale de los límites: se queda en ellos y, ya allí, no se mueve', () => {
    const limits = { step: 1, min: 0, max: 7 };
    expect(stepDecimal('6,5', 1, { ...limits })).toBe('7,0');
    expect(stepDecimal('7', 1, limits)).toBeNull();
    expect(stepDecimal('0', -1, limits)).toBeNull();
    expect(stepDecimal('1', -1, { step: 1, min: 0.25 })).toBe('0,25');
  });

  it('un número fuera de los límites vuelve al más cercano, y no se aleja', () => {
    const limits = { step: 1, min: 20, max: 500 };
    expect(stepDecimal('600', -1, limits)).toBe('500');
    expect(stepDecimal('600', 1, limits)).toBeNull();
    expect(stepDecimal('5', 1, limits)).toBe('20');
    expect(stepDecimal('5', -1, limits)).toBeNull();
  });

  it('vacío se cuenta desde `from`, o no se mueve', () => {
    expect(stepDecimal('', 1, { step: 0.1 })).toBeNull();
    expect(stepDecimal(' ', -1, { step: 0.1, from: 68.85 })).toBe('68,75');
    expect(stepDecimal('', -1, { step: 1, min: 0, from: 0 })).toBe('0');
    expect(stepDecimal('', 1, { step: 1, min: 30, from: 0 })).toBe('30');
  });

  it('si lo escrito no es un número, no se mueve', () => {
    expect(stepDecimal('mucho', 1, { step: 1, from: 3 })).toBeNull();
    expect(stepDecimal('1.000,5', 1, { step: 1 })).toBeNull();
  });
});
