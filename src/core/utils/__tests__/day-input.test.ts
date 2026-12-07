import { formatDayInput, parseDayInput } from '../day-input';

describe('parseDayInput', () => {
  it('convierte dd/mm/aaaa en el día YYYY-MM-DD', () => {
    expect(parseDayInput('15/12/2026')).toBe('2026-12-15');
    expect(parseDayInput('01/01/2000')).toBe('2000-01-01');
    expect(parseDayInput('31/12/2100')).toBe('2100-12-31');
  });

  it('admite día y mes de una cifra, otros separadores y espacios en los extremos', () => {
    expect(parseDayInput('5/3/2027')).toBe('2027-03-05');
    expect(parseDayInput('5-3-2027')).toBe('2027-03-05');
    expect(parseDayInput('5.3.2027')).toBe('2027-03-05');
    expect(parseDayInput('  05/03/2027 ')).toBe('2027-03-05');
  });

  it('el orden es día, mes, año: el mes 13 no existe', () => {
    expect(parseDayInput('12/15/2026')).toBeNull();
    expect(parseDayInput('03/05/2027')).toBe('2027-05-03');
  });

  it('un día que no existe en ese mes no es una fecha', () => {
    expect(parseDayInput('31/02/2027')).toBeNull();
    expect(parseDayInput('31/04/2027')).toBeNull();
    expect(parseDayInput('00/01/2027')).toBeNull();
    expect(parseDayInput('01/00/2027')).toBeNull();
    expect(parseDayInput('32/01/2027')).toBeNull();
  });

  it('el 29 de febrero solo existe en año bisiesto', () => {
    expect(parseDayInput('29/02/2028')).toBe('2028-02-29');
    expect(parseDayInput('29/02/2027')).toBeNull();
    expect(parseDayInput('29/02/2100')).toBeNull();
    expect(parseDayInput('29/02/2000')).toBe('2000-02-29');
  });

  it('el día y el mes llevan una o dos cifras, no tres', () => {
    expect(parseDayInput('001/01/2027')).toBeNull();
    expect(parseDayInput('01/001/2027')).toBeNull();
    expect(parseDayInput('010/10/2027')).toBeNull();
  });

  it('exige el año con cuatro cifras y nada más', () => {
    expect(parseDayInput('15/12/26')).toBeNull();
    expect(parseDayInput('15/12/20260')).toBeNull();
    expect(parseDayInput('15/12/2026 a las 10')).toBeNull();
    expect(parseDayInput('mañana')).toBeNull();
    expect(parseDayInput('')).toBeNull();
    expect(parseDayInput('2026-12-15')).toBeNull();
  });

  it('un año con ceros a la izquierda conserva sus cuatro cifras', () => {
    expect(parseDayInput('01/01/0099')).toBe('0099-01-01');
  });
});

describe('formatDayInput', () => {
  it('escribe el día como dd/mm/aaaa con ceros, con el día del dispositivo', () => {
    expect(formatDayInput(new Date(2027, 2, 5, 23, 59))).toBe('05/03/2027');
    expect(formatDayInput(new Date(2026, 11, 15, 0, 5))).toBe('15/12/2026');
  });

  it('usa el día, el mes y el año del dispositivo también justo después de medianoche (el de UTC puede ser el anterior)', () => {
    expect(formatDayInput(new Date(2026, 11, 1, 0, 30))).toBe('01/12/2026');
    expect(formatDayInput(new Date(2027, 0, 1, 0, 30))).toBe('01/01/2027');
    expect(formatDayInput(new Date(2028, 2, 1, 0, 30))).toBe('01/03/2028');
  });

  it('lo que escribe vuelve a leerse como el mismo día', () => {
    const today = new Date(2028, 1, 29, 12, 0);
    expect(parseDayInput(formatDayInput(today))).toBe('2028-02-29');
  });
});
