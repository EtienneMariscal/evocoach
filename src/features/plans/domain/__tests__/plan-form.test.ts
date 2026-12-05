import {
  PLAN_FORM_ERROR_CODES,
  PLAN_NAME_MAX_LENGTH,
  isPlanFormErrorCode,
  planFormSchema,
  templateNameFormSchema,
  toPlanInput,
  toTemplateName,
} from '../plan-form';

/** Los códigos de error que el esquema produce para unos valores. */
function codes(values: { kind: string; name: string }): string[] {
  const result = planFormSchema.safeParse(values);
  return result.success ? [] : result.error.issues.map((issue) => issue.message);
}

describe('planFormSchema', () => {
  it('acepta una dieta o una rutina con nombre', () => {
    expect(codes({ kind: 'diet', name: 'Definición' })).toEqual([]);
    expect(codes({ kind: 'routine', name: 'Fuerza 3 días' })).toEqual([]);
  });

  it('exige elegir el tipo', () => {
    expect(codes({ kind: '', name: 'Definición' })).toEqual(['kindRequired']);
  });

  it('exige un nombre, y un nombre de solo espacios cuenta como vacío', () => {
    expect(codes({ kind: 'diet', name: '' })).toEqual(['nameRequired']);
    expect(codes({ kind: 'diet', name: '   ' })).toEqual(['nameRequired']);
  });

  it('el nombre llega hasta 120 caracteres; con uno más es demasiado largo', () => {
    expect(codes({ kind: 'diet', name: 'a'.repeat(PLAN_NAME_MAX_LENGTH) })).toEqual([]);
    expect(codes({ kind: 'diet', name: 'a'.repeat(PLAN_NAME_MAX_LENGTH + 1) })).toEqual([
      'nameTooLong',
    ]);
  });

  it('cuenta caracteres, no unidades UTF-16 (un emoji ocupa uno, como en la base de datos)', () => {
    expect(codes({ kind: 'diet', name: '🥗'.repeat(PLAN_NAME_MAX_LENGTH) })).toEqual([]);
    expect(codes({ kind: 'diet', name: '🥗'.repeat(PLAN_NAME_MAX_LENGTH + 1) })).toEqual([
      'nameTooLong',
    ]);
  });

  it('el nombre se mide sin los espacios de los extremos', () => {
    expect(codes({ kind: 'diet', name: ` ${'a'.repeat(PLAN_NAME_MAX_LENGTH)} ` })).toEqual([]);
  });
});

describe('toPlanInput', () => {
  it('guarda el tipo y el nombre sin espacios de más', () => {
    expect(toPlanInput({ kind: 'routine', name: '  Fuerza  ' })).toEqual({
      kind: 'routine',
      name: 'Fuerza',
    });
  });

  it('devuelve null si algo no es válido', () => {
    expect(toPlanInput({ kind: '', name: 'Fuerza' })).toBeNull();
    expect(toPlanInput({ kind: 'diet', name: ' ' })).toBeNull();
    expect(toPlanInput({ kind: 'diet', name: 'a'.repeat(PLAN_NAME_MAX_LENGTH + 1) })).toBeNull();
  });
});

describe('nombre de la plantilla (T4.15)', () => {
  const codesOf = (name: string): string[] => {
    const result = templateNameFormSchema.safeParse({ name });
    return result.success ? [] : result.error.issues.map((issue) => issue.message);
  };

  it('usa los mismos códigos que el nombre de un plan: vacío, solo espacios y demasiado largo', () => {
    expect(codesOf('')).toEqual(['nameRequired']);
    expect(codesOf('   ')).toEqual(['nameRequired']);
    expect(codesOf('a'.repeat(PLAN_NAME_MAX_LENGTH + 1))).toEqual(['nameTooLong']);
    expect(codesOf('a'.repeat(PLAN_NAME_MAX_LENGTH))).toEqual([]);
  });

  it('no pide el tipo: la plantilla copia el del plan', () => {
    expect(codesOf('Definición')).toEqual([]);
  });

  it('el nombre guardado no lleva espacios de más', () => {
    expect(toTemplateName({ name: '  Definición base  ' })).toBe('Definición base');
  });

  it('devuelve null si no es válido', () => {
    expect(toTemplateName({ name: ' ' })).toBeNull();
    expect(toTemplateName({ name: 'a'.repeat(PLAN_NAME_MAX_LENGTH + 1) })).toBeNull();
  });
});

describe('isPlanFormErrorCode', () => {
  it('reconoce los códigos del esquema y nada más', () => {
    for (const code of PLAN_FORM_ERROR_CODES) {
      expect(isPlanFormErrorCode(code)).toBe(true);
    }
    expect(isPlanFormErrorCode('Required')).toBe(false);
    expect(isPlanFormErrorCode(undefined)).toBe(false);
  });
});
