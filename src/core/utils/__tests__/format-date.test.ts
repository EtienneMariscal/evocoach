import { formatLongDate } from '../format-date';

describe('formatLongDate', () => {
  it('escribe el día, el mes en letra y el año en español', () => {
    // Mediodía UTC: el mismo día en cualquier zona horaria razonable.
    expect(formatLongDate('2026-12-03T12:00:00Z')).toBe('3 de diciembre de 2026');
    expect(formatLongDate(new Date('2027-01-15T12:00:00Z'))).toBe('15 de enero de 2027');
  });

  it('un valor que no es una fecha da la cadena vacía y no lanza', () => {
    expect(formatLongDate('')).toBe('');
    expect(formatLongDate('mañana')).toBe('');
    expect(formatLongDate(new Date(Number.NaN))).toBe('');
  });

  it('un idioma que el motor no conoce no lanza: usa el día ISO', () => {
    expect(formatLongDate('2026-12-03T12:00:00Z', 'no-valid-locale-xx-yy-zz-1234567890')).toBe(
      '2026-12-03',
    );
  });
});
