import { DAY_MIN_YEAR, dayFieldError } from '../day-field';

const TODAY = '2026-12-09';

describe('dayFieldError', () => {
  it('un día válido de hoy o anterior no tiene error', () => {
    expect(dayFieldError('09/12/2026', TODAY)).toBeNull();
    expect(dayFieldError('9/12/2026', TODAY)).toBeNull();
    expect(dayFieldError('01/01/2000', TODAY)).toBeNull();
  });

  it('lo que no es un día que exista es `dateInvalid`', () => {
    for (const text of ['', 'ayer', '31/02/2026', '12/13/2026', '09/12/26', '2026-12-09']) {
      expect(dayFieldError(text, TODAY)).toBe('dateInvalid');
    }
  });

  it('antes del año 2000 es `dateRange`, también con un año de cuatro cifras muy bajo', () => {
    expect(DAY_MIN_YEAR).toBe(2000);
    expect(dayFieldError('31/12/1999', TODAY)).toBe('dateRange');
    expect(dayFieldError('01/01/0099', TODAY)).toBe('dateRange');
  });

  it('después de hoy es `dateFuture`; hoy mismo no', () => {
    expect(dayFieldError('10/12/2026', TODAY)).toBe('dateFuture');
    expect(dayFieldError('01/01/2027', TODAY)).toBe('dateFuture');
    expect(dayFieldError('10/12/2026', '2026-12-10')).toBeNull();
  });

  it('el orden de los errores es existir, año mínimo y futuro', () => {
    // Un año 1999 con hoy anterior: gana el rango (no «futuro», no «inválido»).
    expect(dayFieldError('31/12/1999', '1999-01-01')).toBe('dateRange');
  });
});
