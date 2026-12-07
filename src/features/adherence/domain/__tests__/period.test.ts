import { MAX_PERIOD_DAYS, addDays, periodDates, periodEndingOn } from '../period';

describe('addDays', () => {
  it('suma y resta días de calendario', () => {
    expect(addDays('2026-12-07', 0)).toBe('2026-12-07');
    expect(addDays('2026-12-07', 1)).toBe('2026-12-08');
    expect(addDays('2026-12-07', 6)).toBe('2026-12-13');
    expect(addDays('2026-12-07', -6)).toBe('2026-12-01');
  });

  it('pasa de un mes y de un año al siguiente y al anterior', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2027-01-01', -1)).toBe('2026-12-31');
    expect(addDays('2026-01-31', 1)).toBe('2026-02-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });

  it('respeta los años bisiestos', () => {
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2028-02-29', 1)).toBe('2028-03-01');
    expect(addDays('2027-02-28', 1)).toBe('2027-03-01');
  });

  it('cuenta días de calendario aunque haya cambio de hora', () => {
    // En España el horario cambia el 29-3-2026 y el 25-10-2026: ese día dura 23 o 25 horas.
    expect(addDays('2026-03-28', 1)).toBe('2026-03-29');
    expect(addDays('2026-03-29', 1)).toBe('2026-03-30');
    expect(addDays('2026-10-24', 1)).toBe('2026-10-25');
    expect(addDays('2026-10-25', 1)).toBe('2026-10-26');
    expect(addDays('2026-10-26', -1)).toBe('2026-10-25');
  });

  it('da null si el día no existe', () => {
    expect(addDays('2026-02-30', 1)).toBeNull();
    expect(addDays('7 de diciembre', 1)).toBeNull();
    expect(addDays('', 1)).toBeNull();
  });

  it('da null si el número de días no es un entero', () => {
    expect(addDays('2026-12-07', Number.NaN)).toBeNull();
    expect(addDays('2026-12-07', Number.POSITIVE_INFINITY)).toBeNull();
    expect(addDays('2026-12-07', Number.NEGATIVE_INFINITY)).toBeNull();
    expect(addDays('2026-12-07', 1.5)).toBeNull();
  });

  it('da null si el resultado se sale de lo que una fecha puede representar', () => {
    expect(addDays('2026-12-07', 1e12)).toBeNull();
    expect(addDays('2026-12-07', -1e12)).toBeNull();
  });
});

describe('periodEndingOn', () => {
  it('los últimos N días acaban en el día dado, incluido', () => {
    expect(periodEndingOn('2026-12-07', 7)).toEqual({ from: '2026-12-01', to: '2026-12-07' });
    expect(periodEndingOn('2026-12-07', 1)).toEqual({ from: '2026-12-07', to: '2026-12-07' });
    expect(periodEndingOn('2027-01-03', 7)).toEqual({ from: '2026-12-28', to: '2027-01-03' });
  });

  it('admite hasta MAX_PERIOD_DAYS días', () => {
    expect(MAX_PERIOD_DAYS).toBe(366);
    expect(periodEndingOn('2026-12-07', MAX_PERIOD_DAYS)).toEqual({
      from: '2025-12-07',
      to: '2026-12-07',
    });
  });

  it('da null con un número de días que no vale', () => {
    expect(periodEndingOn('2026-12-07', 0)).toBeNull();
    expect(periodEndingOn('2026-12-07', -3)).toBeNull();
    expect(periodEndingOn('2026-12-07', 1.5)).toBeNull();
    expect(periodEndingOn('2026-12-07', Number.NaN)).toBeNull();
    expect(periodEndingOn('2026-12-07', MAX_PERIOD_DAYS + 1)).toBeNull();
  });

  it('da null si el último día no existe', () => {
    expect(periodEndingOn('2026-02-30', 7)).toBeNull();
  });
});

describe('periodDates', () => {
  it('lista los días del más antiguo al más reciente, con los dos extremos', () => {
    expect(periodDates({ from: '2026-12-05', to: '2026-12-08' })).toEqual([
      '2026-12-05',
      '2026-12-06',
      '2026-12-07',
      '2026-12-08',
    ]);
  });

  it('un periodo de un solo día', () => {
    expect(periodDates({ from: '2026-12-07', to: '2026-12-07' })).toEqual(['2026-12-07']);
  });

  it('atraviesa el cambio de mes y de año', () => {
    expect(periodDates({ from: '2026-12-30', to: '2027-01-02' })).toEqual([
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
      '2027-01-02',
    ]);
  });

  it('con `from` posterior a `to` no hay días', () => {
    expect(periodDates({ from: '2026-12-08', to: '2026-12-07' })).toEqual([]);
  });

  it('con un extremo que no es un día que exista no hay días', () => {
    expect(periodDates({ from: '2026-02-30', to: '2026-03-05' })).toEqual([]);
    expect(periodDates({ from: '2026-03-01', to: 'mañana' })).toEqual([]);
  });

  it('un periodo de exactamente MAX_PERIOD_DAYS días no se recorta', () => {
    const dates = periodDates({ from: '2025-12-07', to: '2026-12-07' });
    expect(dates).toHaveLength(MAX_PERIOD_DAYS);
    expect(dates[0]).toBe('2025-12-07');
    expect(dates[MAX_PERIOD_DAYS - 1]).toBe('2026-12-07');
  });

  it('un periodo más largo se queda con los MAX_PERIOD_DAYS días más recientes', () => {
    const dates = periodDates({ from: '2020-01-01', to: '2026-12-07' });
    expect(dates).toHaveLength(MAX_PERIOD_DAYS);
    expect(dates[0]).toBe('2025-12-07');
    expect(dates[MAX_PERIOD_DAYS - 1]).toBe('2026-12-07');
  });

  it('no repite ni se salta ningún día en todo un año con dos cambios de hora', () => {
    const dates = periodDates({ from: '2026-01-01', to: '2026-12-31' });
    expect(dates).toHaveLength(365);
    expect(new Set(dates).size).toBe(365);
    expect(dates).toContain('2026-03-29');
    expect(dates).toContain('2026-10-25');
  });
});
