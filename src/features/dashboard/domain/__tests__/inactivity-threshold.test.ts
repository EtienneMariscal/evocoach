import {
  INACTIVITY_THRESHOLD_MAX_DAYS,
  INACTIVITY_THRESHOLD_MIN_DAYS,
  isThresholdChange,
  parseInactivityThreshold,
} from '../inactivity-threshold';

describe('rango', () => {
  it('es el de la base de datos: de 1 a 30 días', () => {
    expect(INACTIVITY_THRESHOLD_MIN_DAYS).toBe(1);
    expect(INACTIVITY_THRESHOLD_MAX_DAYS).toBe(30);
  });
});

describe('parseInactivityThreshold', () => {
  it.each([
    ['1', 1],
    ['3', 3],
    ['15', 15],
    ['29', 29],
    ['30', 30],
  ])('«%s» vale %i días', (text, days) => {
    expect(parseInactivityThreshold(text)).toEqual({ ok: true, days });
  });

  it('admite espacios en los bordes y ceros a la izquierda', () => {
    expect(parseInactivityThreshold('  7 ')).toEqual({ ok: true, days: 7 });
    expect(parseInactivityThreshold('05')).toEqual({ ok: true, days: 5 });
    expect(parseInactivityThreshold('\t12\n')).toEqual({ ok: true, days: 12 });
  });

  it.each([[''], ['   '], ['\n']])('«%s» está vacío', (text) => {
    expect(parseInactivityThreshold(text)).toEqual({ ok: false, error: 'required' });
  });

  it.each([
    ['3,5'],
    ['3.5'],
    ['-3'],
    ['+3'],
    ['tres'],
    ['3 días'],
    ['1 0'],
    ['1e1'],
    ['0x10'],
    ['٣'],
    ['３'],
  ])('«%s» no es un número entero de días', (text) => {
    expect(parseInactivityThreshold(text)).toEqual({ ok: false, error: 'invalid' });
  });

  it.each([['0'], ['00'], ['31'], ['100'], ['99999999999999999999999']])(
    '«%s» está fuera de 1 a 30',
    (text) => {
      expect(parseInactivityThreshold(text)).toEqual({ ok: false, error: 'range' });
    },
  );

  it('los dos extremos entran y el siguiente de cada lado no', () => {
    expect(parseInactivityThreshold('0').ok).toBe(false);
    expect(parseInactivityThreshold('1').ok).toBe(true);
    expect(parseInactivityThreshold('30').ok).toBe(true);
    expect(parseInactivityThreshold('31').ok).toBe(false);
  });
});

describe('isThresholdChange', () => {
  it('es un cambio si es válido y distinto del guardado', () => {
    expect(isThresholdChange('5', 3)).toBe(true);
    expect(isThresholdChange(' 05 ', 3)).toBe(true);
    expect(isThresholdChange('30', 29)).toBe(true);
  });

  it('el mismo valor, escrito como sea, no es un cambio', () => {
    expect(isThresholdChange('3', 3)).toBe(false);
    expect(isThresholdChange('03', 3)).toBe(false);
    expect(isThresholdChange(' 3 ', 3)).toBe(false);
  });

  it('un texto que no vale nunca es un cambio', () => {
    expect(isThresholdChange('', 3)).toBe(false);
    expect(isThresholdChange('abc', 3)).toBe(false);
    expect(isThresholdChange('3,5', 3)).toBe(false);
    expect(isThresholdChange('0', 3)).toBe(false);
    expect(isThresholdChange('31', 3)).toBe(false);
  });
});
