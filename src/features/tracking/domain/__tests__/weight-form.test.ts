import {
  WEIGHT_DATE_MIN_YEAR,
  WEIGHT_FORM_ERROR_CODES,
  isWeightFormErrorCode,
  toWeightInput,
  weightFormSchema,
} from '../weight-form';

const TODAY = '2026-12-09';

const issues = (value: string, date: string): [string, string][] => {
  const result = weightFormSchema(TODAY).safeParse({ value, date });
  return result.success
    ? []
    : result.error.issues.map((issue) => [String(issue.path[0]), issue.message]);
};

describe('weightFormSchema · el peso', () => {
  it('acepta kilos con coma o con punto y con o sin decimales', () => {
    expect(issues('72,5', '09/12/2026')).toEqual([]);
    expect(issues('72.5', '09/12/2026')).toEqual([]);
    expect(issues('72', '09/12/2026')).toEqual([]);
    expect(issues(' 72,5 ', '09/12/2026')).toEqual([]);
  });

  it('vacío o solo espacios es obligatorio', () => {
    expect(issues('', '09/12/2026')).toEqual([['value', 'valueRequired']]);
    expect(issues('   ', '09/12/2026')).toEqual([['value', 'valueRequired']]);
  });

  it('lo que no es un número es inválido (letras, signo, dos separadores, unidad)', () => {
    for (const text of ['abc', '-72', '72,5,1', '72,5 kg', '7 2', '1e2']) {
      expect(issues(text, '09/12/2026')).toEqual([['value', 'valueInvalid']]);
    }
  });

  it('de 20 a 500 kg, extremos incluidos', () => {
    expect(issues('20', '09/12/2026')).toEqual([]);
    expect(issues('500', '09/12/2026')).toEqual([]);
    expect(issues('19,99', '09/12/2026')).toEqual([['value', 'valueRange']]);
    expect(issues('500,01', '09/12/2026')).toEqual([['value', 'valueRange']]);
    expect(issues('0', '09/12/2026')).toEqual([['value', 'valueRange']]);
    expect(issues('720', '09/12/2026')).toEqual([['value', 'valueRange']]);
  });

  it('el rango se mira con el valor ya redondeado a centésimas, como la base de datos', () => {
    expect(issues('19,995', '09/12/2026')).toEqual([]);
    expect(issues('500,004', '09/12/2026')).toEqual([]);
    expect(issues('500,005', '09/12/2026')).toEqual([['value', 'valueRange']]);
    expect(issues('19,994', '09/12/2026')).toEqual([['value', 'valueRange']]);
  });
});

describe('weightFormSchema · el día', () => {
  it('acepta hoy y días anteriores en dd/mm/aaaa', () => {
    expect(issues('72', '09/12/2026')).toEqual([]);
    expect(issues('72', '9/12/2026')).toEqual([]);
    expect(issues('72', '01/01/2026')).toEqual([]);
    expect(issues('72', '01/01/2000')).toEqual([]);
  });

  it('un día que no existe, un texto o un año de dos cifras no son una fecha', () => {
    for (const text of ['', 'ayer', '31/02/2026', '12/13/2026', '09/12/26', '2026-12-09']) {
      expect(issues('72', text)).toEqual([['date', 'dateInvalid']]);
    }
  });

  it('antes del año 2000 la base de datos no lo admite', () => {
    expect(WEIGHT_DATE_MIN_YEAR).toBe(2000);
    expect(issues('72', '31/12/1999')).toEqual([['date', 'dateRange']]);
    expect(issues('72', '01/01/0099')).toEqual([['date', 'dateRange']]);
  });

  it('un día que aún no ha llegado no se puede registrar', () => {
    expect(issues('72', '10/12/2026')).toEqual([['date', 'dateFuture']]);
    expect(issues('72', '01/01/2027')).toEqual([['date', 'dateFuture']]);
  });

  it('«hoy» es el que se le pasa al esquema', () => {
    const tomorrow = weightFormSchema('2026-12-10').safeParse({ value: '72', date: '10/12/2026' });
    expect(tomorrow.success).toBe(true);
  });

  it('el peso y el día se validan a la vez y cada error va a su campo', () => {
    expect(issues('abc', '31/02/2026')).toEqual([
      ['value', 'valueInvalid'],
      ['date', 'dateInvalid'],
    ]);
  });
});

describe('toWeightInput', () => {
  it('da los kilos y el día YYYY-MM-DD', () => {
    expect(toWeightInput({ value: '72,5', date: '09/12/2026' }, TODAY)).toEqual({
      valueKg: 72.5,
      localDate: '2026-12-09',
    });
  });

  it('redondea a centésimas con el empate hacia arriba, como numeric(6, 2)', () => {
    expect(toWeightInput({ value: '72,555', date: '09/12/2026' }, TODAY)?.valueKg).toBe(72.56);
    expect(toWeightInput({ value: '72,554', date: '09/12/2026' }, TODAY)?.valueKg).toBe(72.55);
    expect(toWeightInput({ value: '72.5', date: '9/12/2026' }, TODAY)).toEqual({
      valueKg: 72.5,
      localDate: '2026-12-09',
    });
  });

  it('con algo inválido da null', () => {
    expect(toWeightInput({ value: '', date: '09/12/2026' }, TODAY)).toBeNull();
    expect(toWeightInput({ value: '72', date: '10/12/2026' }, TODAY)).toBeNull();
    expect(toWeightInput({ value: '5', date: '09/12/2026' }, TODAY)).toBeNull();
  });
});

describe('isWeightFormErrorCode', () => {
  it('reconoce los códigos del esquema y nada más', () => {
    for (const code of WEIGHT_FORM_ERROR_CODES) {
      expect(isWeightFormErrorCode(code)).toBe(true);
    }
    expect(isWeightFormErrorCode('otro')).toBe(false);
    expect(isWeightFormErrorCode(undefined)).toBe(false);
    expect(isWeightFormErrorCode(3)).toBe(false);
  });

  it('todos los códigos que el esquema emite están en la lista', () => {
    const emitted = [
      ...issues('', '09/12/2026'),
      ...issues('abc', 'x'),
      ...issues('5', '31/12/1999'),
      ...issues('72', '10/12/2026'),
    ].map(([, code]) => code);
    for (const code of emitted) {
      expect(isWeightFormErrorCode(code)).toBe(true);
    }
  });
});
