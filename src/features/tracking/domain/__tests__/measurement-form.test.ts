import {
  MEASUREMENT_FORM_ERROR_CODES,
  isMeasurementFormErrorCode,
  measurementFormSchema,
  toMeasurementInput,
} from '../measurement-form';
import { MEASUREMENT_RANGES, MEASUREMENT_TYPES, type MeasurementType } from '../measurements';

const TODAY = '2026-12-09';

const issues = (
  value: string,
  date: string,
  type: MeasurementType = 'waist',
): [string, string][] => {
  const result = measurementFormSchema(TODAY).safeParse({ type, value, date });
  return result.success
    ? []
    : result.error.issues.map((issue) => [String(issue.path[0]), issue.message]);
};

describe('measurementFormSchema · el valor', () => {
  it('acepta valores con coma o con punto y con o sin decimales', () => {
    expect(issues('81,5', '09/12/2026')).toEqual([]);
    expect(issues('81.5', '09/12/2026')).toEqual([]);
    expect(issues('81', '09/12/2026')).toEqual([]);
    expect(issues(' 81,5 ', '09/12/2026')).toEqual([]);
  });

  it('vacío o solo espacios es obligatorio', () => {
    expect(issues('', '09/12/2026')).toEqual([['value', 'valueRequired']]);
    expect(issues('   ', '09/12/2026')).toEqual([['value', 'valueRequired']]);
  });

  it('lo que no es un número es inválido (letras, signo, dos separadores, unidad)', () => {
    for (const text of ['abc', '-81', '81,5,1', '81,5 cm', '8 1', '1e2', '18 %']) {
      expect(issues(text, '09/12/2026')).toEqual([['value', 'valueInvalid']]);
    }
  });

  it.each(MEASUREMENT_TYPES)('«%s»: sus dos extremos valen y un paso por fuera no', (type) => {
    const { min, max } = MEASUREMENT_RANGES[type];
    expect(issues(String(min), '09/12/2026', type)).toEqual([]);
    expect(issues(String(max), '09/12/2026', type)).toEqual([]);
    expect(issues(String(min - 0.01).replace('.', ','), '09/12/2026', type)).toEqual([
      ['value', 'valueRange'],
    ]);
    expect(issues(String(max + 0.01).replace('.', ','), '09/12/2026', type)).toEqual([
      ['value', 'valueRange'],
    ]);
  });

  it('el mismo número vale para un tipo y no para otro', () => {
    // 150 cm: de muslo es el máximo; de brazo, imposible; de pecho, normal.
    expect(issues('150', '09/12/2026', 'thigh')).toEqual([]);
    expect(issues('150', '09/12/2026', 'arm')).toEqual([['value', 'valueRange']]);
    expect(issues('150', '09/12/2026', 'chest')).toEqual([]);
    // 80 de grasa es imposible; 80 de cintura, normal.
    expect(issues('80', '09/12/2026', 'body_fat_pct')).toEqual([['value', 'valueRange']]);
    expect(issues('80', '09/12/2026', 'waist')).toEqual([]);
  });

  it('el rango se mira con el valor ya redondeado a centésimas, como la base de datos', () => {
    expect(issues('4,995', '09/12/2026', 'arm')).toEqual([]);
    expect(issues('4,994', '09/12/2026', 'arm')).toEqual([['value', 'valueRange']]);
    expect(issues('75,004', '09/12/2026', 'body_fat_pct')).toEqual([]);
    expect(issues('75,005', '09/12/2026', 'body_fat_pct')).toEqual([['value', 'valueRange']]);
  });

  it('un tipo que no existe (ni el peso) no pasa el esquema', () => {
    for (const type of ['weight', 'otro', '']) {
      const result = measurementFormSchema(TODAY).safeParse({
        type,
        value: '81',
        date: '09/12/2026',
      });
      expect(result.success).toBe(false);
    }
  });
});

describe('measurementFormSchema · el día', () => {
  it('acepta hoy y días anteriores en dd/mm/aaaa', () => {
    expect(issues('81', '09/12/2026')).toEqual([]);
    expect(issues('81', '9/12/2026')).toEqual([]);
    expect(issues('81', '01/01/2000')).toEqual([]);
  });

  it('un día que no existe, un texto o un año de dos cifras no son una fecha', () => {
    for (const text of ['', 'ayer', '31/02/2026', '12/13/2026', '09/12/26', '2026-12-09']) {
      expect(issues('81', text)).toEqual([['date', 'dateInvalid']]);
    }
  });

  it('antes del año 2000 la base de datos no lo admite', () => {
    expect(issues('81', '31/12/1999')).toEqual([['date', 'dateRange']]);
  });

  it('un día que aún no ha llegado no se puede registrar', () => {
    expect(issues('81', '10/12/2026')).toEqual([['date', 'dateFuture']]);
  });

  it('«hoy» es el que se le pasa al esquema', () => {
    const tomorrow = measurementFormSchema('2026-12-10').safeParse({
      type: 'waist',
      value: '81',
      date: '10/12/2026',
    });
    expect(tomorrow.success).toBe(true);
  });

  it('el valor y el día se validan a la vez y cada error va a su campo', () => {
    expect(issues('abc', '31/02/2026')).toEqual([
      ['value', 'valueInvalid'],
      ['date', 'dateInvalid'],
    ]);
    expect(issues('', '10/12/2026')).toEqual([
      ['value', 'valueRequired'],
      ['date', 'dateFuture'],
    ]);
  });
});

describe('toMeasurementInput', () => {
  it('da el tipo, el valor y el día YYYY-MM-DD', () => {
    expect(toMeasurementInput({ type: 'hip', value: '95,5', date: '09/12/2026' }, TODAY)).toEqual({
      type: 'hip',
      value: 95.5,
      localDate: '2026-12-09',
    });
  });

  it('redondea a centésimas con el empate hacia arriba, como numeric(6, 2)', () => {
    const at = (value: string) =>
      toMeasurementInput({ type: 'waist', value, date: '09/12/2026' }, TODAY)?.value;
    expect(at('81,555')).toBe(81.56);
    expect(at('81,554')).toBe(81.55);
    expect(at('81.5')).toBe(81.5);
  });

  it('con algo inválido da null', () => {
    expect(toMeasurementInput({ type: 'waist', value: '', date: '09/12/2026' }, TODAY)).toBeNull();
    expect(
      toMeasurementInput({ type: 'waist', value: '81', date: '10/12/2026' }, TODAY),
    ).toBeNull();
    expect(toMeasurementInput({ type: 'arm', value: '150', date: '09/12/2026' }, TODAY)).toBeNull();
  });
});

describe('isMeasurementFormErrorCode', () => {
  it('reconoce los códigos del esquema y nada más', () => {
    for (const code of MEASUREMENT_FORM_ERROR_CODES) {
      expect(isMeasurementFormErrorCode(code)).toBe(true);
    }
    expect(isMeasurementFormErrorCode('otro')).toBe(false);
    expect(isMeasurementFormErrorCode(undefined)).toBe(false);
    expect(isMeasurementFormErrorCode(3)).toBe(false);
  });

  it('todos los códigos que el esquema emite están en la lista, y la lista no tiene de más', () => {
    const emitted = [
      ...issues('', '09/12/2026'),
      ...issues('abc', 'x'),
      ...issues('5', '31/12/1999'),
      ...issues('72', '10/12/2026'),
      ...issues('500', '09/12/2026'),
    ].map(([, code]) => code);
    for (const code of emitted) {
      expect(isMeasurementFormErrorCode(code)).toBe(true);
    }
    expect([...new Set(emitted)].sort()).toEqual([...MEASUREMENT_FORM_ERROR_CODES].sort());
  });
});
