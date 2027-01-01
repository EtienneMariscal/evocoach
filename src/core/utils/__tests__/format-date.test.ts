import {
  formatLocalDay,
  formatLocalWeekday,
  formatLocalWeekdayAndMonth,
  formatLongDate,
  formatTime,
} from '../format-date';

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

describe('formatLocalWeekday', () => {
  it('escribe el día de la semana y el del mes, con la inicial en mayúscula', () => {
    expect(formatLocalWeekday('2026-12-07')).toBe('Lunes 7');
    expect(formatLocalWeekday('2026-12-09')).toBe('Miércoles 9');
    expect(formatLocalWeekday('2026-12-13')).toBe('Domingo 13');
  });

  it('no lo mueve de día por la zona horaria ni por el cambio de año', () => {
    expect(formatLocalWeekday('2027-01-01')).toBe('Viernes 1');
    expect(formatLocalWeekday('2028-02-29')).toBe('Martes 29');
  });

  it('un día que no existe, o un texto que no es un día, se deja tal cual', () => {
    expect(formatLocalWeekday('2026-02-30')).toBe('2026-02-30');
    expect(formatLocalWeekday('mañana')).toBe('mañana');
    expect(formatLocalWeekday('')).toBe('');
  });

  it('un idioma que el motor no conoce no lanza: deja el día ISO', () => {
    expect(formatLocalWeekday('2026-12-07', 'no-valid-locale-xx-yy-zz-1234567890')).toBe(
      '2026-12-07',
    );
  });
});

describe('formatLocalWeekdayAndMonth', () => {
  it('añade el mes, y un día que no existe se deja tal cual', () => {
    expect(formatLocalWeekdayAndMonth('2026-12-31')).toBe('Jueves, 31 de diciembre');
    expect(formatLocalWeekdayAndMonth('2026-02-30')).toBe('2026-02-30');
  });
});

describe('formatTime', () => {
  it('escribe la hora y los minutos con dos cifras, en la zona horaria del dispositivo', () => {
    expect(formatTime(new Date(2026, 11, 11, 16, 34))).toBe('16:34');
    expect(formatTime(new Date(2026, 11, 11, 9, 5))).toBe('09:05');
    expect(formatTime(new Date(2026, 11, 11, 0, 0))).toBe('00:00');
  });

  it('acepta un instante ISO', () => {
    const instant = new Date(2026, 11, 11, 7, 8);
    expect(formatTime(instant.toISOString())).toBe('07:08');
  });

  it('un valor que no es una fecha da la cadena vacía y no lanza', () => {
    expect(formatTime('')).toBe('');
    expect(formatTime('mañana')).toBe('');
    expect(formatTime(new Date(Number.NaN))).toBe('');
  });

  it('un idioma que el motor no conoce no lanza: usa la hora local en formato de 24 h', () => {
    expect(formatTime(new Date(2026, 11, 11, 9, 5), 'no-valid-locale-xx-yy-zz-1234567890')).toBe(
      '09:05',
    );
  });
});
