import {
  ASSIGN_FORM_ERROR_CODES,
  START_DATE_MAX_YEAR,
  START_DATE_MIN_YEAR,
  assignFormSchema,
  formatStartDateInput,
  isAssignFormErrorCode,
  isStartDateInRange,
  parseStartDate,
  toAssignInput,
} from '../assign-form';

const codes = (startsOn: string): string[] => {
  const result = assignFormSchema.safeParse({ startsOn });
  return result.success ? [] : result.error.issues.map((issue) => issue.message);
};

describe('parseStartDate', () => {
  it('convierte dd/mm/aaaa en el día YYYY-MM-DD', () => {
    expect(parseStartDate('15/12/2026')).toBe('2026-12-15');
    expect(parseStartDate('01/01/2000')).toBe('2000-01-01');
    expect(parseStartDate('31/12/2100')).toBe('2100-12-31');
  });

  it('admite día y mes de una cifra, otros separadores y espacios en los extremos', () => {
    expect(parseStartDate('5/3/2027')).toBe('2027-03-05');
    expect(parseStartDate('5-3-2027')).toBe('2027-03-05');
    expect(parseStartDate('5.3.2027')).toBe('2027-03-05');
    expect(parseStartDate('  05/03/2027 ')).toBe('2027-03-05');
  });

  it('el orden es día, mes, año: el mes 13 no existe', () => {
    expect(parseStartDate('12/15/2026')).toBeNull();
    expect(parseStartDate('03/05/2027')).toBe('2027-05-03');
  });

  it('un día que no existe en ese mes no es una fecha', () => {
    expect(parseStartDate('31/02/2027')).toBeNull();
    expect(parseStartDate('31/04/2027')).toBeNull();
    expect(parseStartDate('00/01/2027')).toBeNull();
    expect(parseStartDate('01/00/2027')).toBeNull();
    expect(parseStartDate('32/01/2027')).toBeNull();
  });

  it('el 29 de febrero solo existe en año bisiesto', () => {
    expect(parseStartDate('29/02/2028')).toBe('2028-02-29');
    expect(parseStartDate('29/02/2027')).toBeNull();
    expect(parseStartDate('29/02/2100')).toBeNull();
    expect(parseStartDate('29/02/2000')).toBe('2000-02-29');
  });

  it('el día y el mes llevan una o dos cifras, no tres', () => {
    expect(parseStartDate('001/01/2027')).toBeNull();
    expect(parseStartDate('01/001/2027')).toBeNull();
    expect(parseStartDate('010/10/2027')).toBeNull();
  });

  it('exige el año con cuatro cifras y nada más', () => {
    expect(parseStartDate('15/12/26')).toBeNull();
    expect(parseStartDate('15/12/20260')).toBeNull();
    expect(parseStartDate('15/12/2026 a las 10')).toBeNull();
    expect(parseStartDate('mañana')).toBeNull();
    expect(parseStartDate('')).toBeNull();
    expect(parseStartDate('2026-12-15')).toBeNull();
  });

  it('un año con ceros a la izquierda conserva sus cuatro cifras', () => {
    expect(parseStartDate('01/01/0099')).toBe('0099-01-01');
  });
});

describe('isStartDateInRange', () => {
  it('es el mismo rango que la base de datos: de 2000 a 2100', () => {
    expect(START_DATE_MIN_YEAR).toBe(2000);
    expect(START_DATE_MAX_YEAR).toBe(2100);
    expect(isStartDateInRange('2000-01-01')).toBe(true);
    expect(isStartDateInRange('2100-12-31')).toBe(true);
    expect(isStartDateInRange('1999-12-31')).toBe(false);
    expect(isStartDateInRange('2101-01-01')).toBe(false);
  });
});

describe('assignFormSchema', () => {
  it('vacío o solo espacios vale: el plan se asigna sin fecha', () => {
    expect(codes('')).toEqual([]);
    expect(codes('   ')).toEqual([]);
  });

  it('una fecha real dentro del rango vale', () => {
    expect(codes('15/12/2026')).toEqual([]);
  });

  it('un texto que no es una fecha, o un día que no existe, da dateInvalid', () => {
    expect(codes('mañana')).toEqual(['dateInvalid']);
    expect(codes('31/02/2027')).toEqual(['dateInvalid']);
    expect(codes('15/12/26')).toEqual(['dateInvalid']);
  });

  it('una fecha real fuera del rango de la base de datos da dateRange', () => {
    expect(codes('31/12/1999')).toEqual(['dateRange']);
    expect(codes('01/01/2101')).toEqual(['dateRange']);
  });
});

describe('toAssignInput', () => {
  it('sin fecha guarda null, no una cadena vacía', () => {
    expect(toAssignInput({ startsOn: '' })).toEqual({ startsOn: null });
    expect(toAssignInput({ startsOn: '  ' })).toEqual({ startsOn: null });
  });

  it('con fecha guarda el día YYYY-MM-DD', () => {
    expect(toAssignInput({ startsOn: ' 5/3/2027 ' })).toEqual({ startsOn: '2027-03-05' });
  });

  it('devuelve null si algo no es válido', () => {
    expect(toAssignInput({ startsOn: 'mañana' })).toBeNull();
    expect(toAssignInput({ startsOn: '01/01/2101' })).toBeNull();
  });
});

describe('formatStartDateInput', () => {
  it('escribe el día como dd/mm/aaaa con ceros, con el día del dispositivo', () => {
    expect(formatStartDateInput(new Date(2027, 2, 5, 23, 59))).toBe('05/03/2027');
    expect(formatStartDateInput(new Date(2026, 11, 15, 0, 5))).toBe('15/12/2026');
  });

  it('lo que escribe vuelve a leerse como el mismo día', () => {
    const today = new Date(2028, 1, 29, 12, 0);
    expect(parseStartDate(formatStartDateInput(today))).toBe('2028-02-29');
  });
});

describe('isAssignFormErrorCode', () => {
  it('reconoce los códigos del esquema y nada más', () => {
    for (const code of ASSIGN_FORM_ERROR_CODES) {
      expect(isAssignFormErrorCode(code)).toBe(true);
    }
    expect(isAssignFormErrorCode('Required')).toBe(false);
    expect(isAssignFormErrorCode(undefined)).toBe(false);
  });
});
