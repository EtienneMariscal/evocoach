import { addDays, daysBetween, isoWeekday, localDateToDate, toLocalDate } from '../local-date';

describe('addDays', () => {
  it('suma y resta días de calendario, también al cruzar mes y año', () => {
    expect(addDays('2026-12-11', 7)).toBe('2026-12-18');
    expect(addDays('2026-12-11', -7)).toBe('2026-12-04');
    expect(addDays('2026-12-28', 7)).toBe('2027-01-04');
    expect(addDays('2027-01-03', -7)).toBe('2026-12-27');
    expect(addDays('2026-03-02', -2)).toBe('2026-02-28');
  });

  it('con 0 da la misma fecha', () => {
    expect(addDays('2026-12-11', 0)).toBe('2026-12-11');
  });

  it('escribe el año siempre con cuatro cifras', () => {
    expect(addDays('0099-12-31', 1)).toBe('0100-01-01');
    expect(addDays('0000-01-01', 1)).toBe('0000-01-02');
  });

  it('cuenta bien los años bisiestos', () => {
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2028-02-28', 2)).toBe('2028-03-01');
    expect(addDays('2027-02-28', 1)).toBe('2027-03-01');
  });

  it('no depende de los cambios de hora: siempre días enteros', () => {
    expect(addDays('2026-03-28', 1)).toBe('2026-03-29');
    expect(addDays('2026-03-28', 2)).toBe('2026-03-30');
    expect(addDays('2026-10-24', 2)).toBe('2026-10-26');
  });

  it('es null con una fecha que no existe o con días que no son enteros', () => {
    expect(addDays('2026-02-30', 1)).toBeNull();
    expect(addDays('mañana', 1)).toBeNull();
    expect(addDays('2026-12-11', 0.5)).toBeNull();
    expect(addDays('2026-12-11', Number.NaN)).toBeNull();
    expect(addDays('2026-12-11', Number.POSITIVE_INFINITY)).toBeNull();
  });

  it('es null si el resultado se sale de los años 0000–9999', () => {
    expect(addDays('9999-12-31', 1)).toBeNull();
    expect(addDays('0000-01-01', -1)).toBeNull();
    expect(addDays('9999-12-30', 1)).toBe('9999-12-31');
  });
});

describe('toLocalDate', () => {
  it('da el día de calendario del dispositivo con ceros a la izquierda', () => {
    expect(toLocalDate(new Date(2026, 0, 5, 10, 30))).toBe('2026-01-05');
    expect(toLocalDate(new Date(2026, 11, 31, 23, 59, 59))).toBe('2026-12-31');
  });

  it('cuenta la hora local, no la de UTC: a las 00:30 locales ya es el día siguiente', () => {
    expect(toLocalDate(new Date(2026, 5, 1, 0, 30))).toBe('2026-06-01');
    expect(toLocalDate(new Date(2026, 5, 1, 23, 30))).toBe('2026-06-01');
  });

  it('rellena el año hasta cuatro cifras', () => {
    const early = new Date(2000, 0, 1);
    early.setFullYear(42);
    expect(toLocalDate(early)).toBe('0042-01-01');
  });

  it('sin argumento da hoy', () => {
    expect(toLocalDate()).toBe(toLocalDate(new Date()));
  });
});

describe('qué es una fecha válida (la validación que comparten daysBetween, isoWeekday y localDateToDate)', () => {
  const valid = (value: string) => daysBetween(value, '2026-12-05') !== null;

  it.each(['2026-12-05', '2024-02-29', '0042-03-01'])('acepta %s', (value) => {
    expect(valid(value)).toBe(true);
  });

  it.each([
    '2026-02-29',
    '2026-04-31',
    '2026-13-01',
    '2026-00-10',
    '2026-12-00',
    '2026-12-32',
    '2026-1-5',
    '26-12-05',
    '2026-12-05T10:00:00Z',
    'x2026-12-05',
    ' 2026-12-05',
    '2026-12-05 ',
    '',
    'hoy',
  ])('rechaza %j', (value) => {
    expect(valid(value)).toBe(false);
    expect(isoWeekday(value)).toBeNull();
    expect(localDateToDate(value)).toBeNull();
  });
});

describe('daysBetween', () => {
  it('cuenta días de calendario, con signo', () => {
    expect(daysBetween('2026-12-05', '2026-12-05')).toBe(0);
    expect(daysBetween('2026-12-05', '2026-12-08')).toBe(3);
    expect(daysBetween('2026-12-08', '2026-12-05')).toBe(-3);
  });

  it('cruza meses y años, y cuenta el 29 de febrero de un año bisiesto', () => {
    expect(daysBetween('2026-12-31', '2027-01-01')).toBe(1);
    expect(daysBetween('2024-02-28', '2024-03-01')).toBe(2);
    expect(daysBetween('2025-02-28', '2025-03-01')).toBe(1);
    expect(daysBetween('2026-01-01', '2027-01-01')).toBe(365);
  });

  it('no se ve afectado por los cambios de hora', () => {
    expect(daysBetween('2026-03-28', '2026-03-30')).toBe(2);
    expect(daysBetween('2026-10-24', '2026-10-26')).toBe(2);
  });

  it('cuenta bien los años de dos cifras (el año 42 no es 1942)', () => {
    expect(daysBetween('0042-03-01', '2026-03-01')).toBe(724641);
    expect(isoWeekday('0042-03-01')).toBe(6);
  });

  it('es null si alguna de las dos no es una fecha válida', () => {
    expect(daysBetween('2026-02-30', '2026-03-01')).toBeNull();
    expect(daysBetween('2026-03-01', 'mañana')).toBeNull();
  });
});

describe('isoWeekday', () => {
  it('da 1 para el lunes y 7 para el domingo, como plan_days.weekdays', () => {
    expect(isoWeekday('2026-12-07')).toBe(1);
    expect(isoWeekday('2026-12-08')).toBe(2);
    expect(isoWeekday('2026-12-09')).toBe(3);
    expect(isoWeekday('2026-12-10')).toBe(4);
    expect(isoWeekday('2026-12-11')).toBe(5);
    expect(isoWeekday('2026-12-12')).toBe(6);
    expect(isoWeekday('2026-12-13')).toBe(7);
  });

  it('vale para fechas anteriores a 1970 y para el propio 1 de enero de 1970 (jueves)', () => {
    expect(isoWeekday('1970-01-01')).toBe(4);
    expect(isoWeekday('1969-12-31')).toBe(3);
    expect(isoWeekday('1969-12-29')).toBe(1);
    expect(isoWeekday('1900-01-01')).toBe(1);
  });

  it('no se descuadra con las fechas muy anteriores a 1970 (el resto de dividir un número negativo)', () => {
    expect(isoWeekday('1969-12-25')).toBe(4);
    expect(isoWeekday('1960-01-01')).toBe(5);
  });

  it('es null si no es una fecha válida', () => {
    expect(isoWeekday('2026-02-30')).toBeNull();
    expect(isoWeekday('lunes')).toBeNull();
  });
});

describe('localDateToDate', () => {
  it('es el mediodía local de ese día, y vuelve a la misma fecha', () => {
    const date = localDateToDate('2026-12-07');
    expect(date).not.toBeNull();
    expect(date?.getHours()).toBe(12);
    expect(toLocalDate(date ?? new Date(NaN))).toBe('2026-12-07');
  });

  it('es el mediodía local también en horario de verano', () => {
    expect(localDateToDate('2026-07-15')?.getHours()).toBe(12);
    expect(localDateToDate('2026-12-15')?.getHours()).toBe(12);
  });

  it('no se mueve de día con los cambios de hora', () => {
    expect(toLocalDate(localDateToDate('2026-03-29') ?? new Date(NaN))).toBe('2026-03-29');
    expect(toLocalDate(localDateToDate('2026-10-25') ?? new Date(NaN))).toBe('2026-10-25');
  });

  it('es null si no es una fecha válida', () => {
    expect(localDateToDate('2026-02-30')).toBeNull();
    expect(localDateToDate('mañana')).toBeNull();
  });
});
