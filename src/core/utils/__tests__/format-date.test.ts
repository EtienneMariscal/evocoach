import { formatLocalDay, formatLongDate } from '../format-date';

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

describe('formatLocalDay', () => {
  it('escribe un día «de día» (aaaa-mm-dd) en español, sin moverlo de día por la zona horaria', () => {
    expect(formatLocalDay('2026-12-07')).toBe('7 de diciembre de 2026');
    expect(formatLocalDay('2027-01-01')).toBe('1 de enero de 2027');
    expect(formatLocalDay('2028-02-29')).toBe('29 de febrero de 2028');
  });

  it('un día que no existe, o un texto que no es un día, se deja tal cual', () => {
    expect(formatLocalDay('2026-02-30')).toBe('2026-02-30');
    expect(formatLocalDay('mañana')).toBe('mañana');
    expect(formatLocalDay('')).toBe('');
  });
});
