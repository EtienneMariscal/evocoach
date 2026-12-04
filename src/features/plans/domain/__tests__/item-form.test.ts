import {
  DEFAULT_QUANTITY_FORM,
  QUANTITY_FORM_ERROR_CODES,
  isQuantityFormErrorCode,
  quantityFormSchema,
  quantityToText,
  toQuantityG,
} from '../item-form';

const codeOf = (quantity: string) => {
  const result = quantityFormSchema.safeParse({ quantity });
  return result.success ? null : result.error.issues[0]?.message;
};

describe('quantityFormSchema', () => {
  it('acepta gramos con coma o con punto, de 0,01 a 5000', () => {
    for (const ok of ['150', '72,5', '72.5', ',5', '0,01', '5000', ' 100 ']) {
      expect(codeOf(ok)).toBeNull();
    }
  });

  it('vacío o solo espacios pide la cantidad', () => {
    expect(codeOf('')).toBe('quantityRequired');
    expect(codeOf('   ')).toBe('quantityRequired');
  });

  it('lo que no es un número es «quantityInvalid»', () => {
    for (const bad of ['abc', '1,2,3', '-5', '1e3', '12 g', '1.000,5']) {
      expect(codeOf(bad)).toBe('quantityInvalid');
    }
  });

  it('fuera de lo que admite la base de datos es «quantityRange»', () => {
    // 0 no es > 0; 0,004 redondea a 0,00; 5000,01 pasa de 5000.
    for (const out of ['0', '0,004', '5000,01', '5001', '99999']) {
      expect(codeOf(out)).toBe('quantityRange');
    }
  });

  it('0,005 redondea hacia arriba a 0,01 (como numeric(7, 2)) y entra', () => {
    expect(codeOf('0,005')).toBeNull();
    expect(toQuantityG({ quantity: '0,005' })).toBe(0.01);
  });
});

describe('toQuantityG', () => {
  it('devuelve los gramos como número, con los decimales de más redondeados a la centésima', () => {
    expect(toQuantityG({ quantity: '150' })).toBe(150);
    expect(toQuantityG({ quantity: '72,5' })).toBe(72.5);
    expect(toQuantityG({ quantity: '72,555' })).toBe(72.56);
  });

  it('devuelve null si no pasa la validación', () => {
    expect(toQuantityG({ quantity: '' })).toBeNull();
    expect(toQuantityG({ quantity: 'x' })).toBeNull();
    expect(toQuantityG({ quantity: '5001' })).toBeNull();
  });
});

describe('quantityToText', () => {
  it('escribe la cantidad con coma decimal y sin ceros de relleno', () => {
    expect(quantityToText(150)).toBe('150');
    expect(quantityToText(72.5)).toBe('72,5');
    expect(quantityToText(0.05)).toBe('0,05');
    expect(quantityToText(5000)).toBe('5000');
  });

  it('lo que escribe se vuelve a leer igual', () => {
    for (const grams of [0.01, 1.25, 72.5, 1234.56, 5000]) {
      expect(toQuantityG({ quantity: quantityToText(grams) })).toBe(grams);
    }
  });
});

describe('códigos y valor por defecto', () => {
  it('reconoce solo sus códigos', () => {
    for (const code of QUANTITY_FORM_ERROR_CODES) {
      expect(isQuantityFormErrorCode(code)).toBe(true);
    }
    expect(isQuantityFormErrorCode('mealTypeRequired')).toBe(false);
    expect(isQuantityFormErrorCode(undefined)).toBe(false);
  });

  it('empieza en 100 g y es válido', () => {
    expect(DEFAULT_QUANTITY_FORM).toEqual({ quantity: '100' });
    expect(toQuantityG(DEFAULT_QUANTITY_FORM)).toBe(100);
  });
});
