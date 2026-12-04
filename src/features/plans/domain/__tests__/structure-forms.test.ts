import { DAY_NAME_MAX_LENGTH, MEAL_LABEL_MAX_LENGTH } from '../plan-structure';
import {
  STRUCTURE_FORM_ERROR_CODES,
  dayFormSchema,
  isStructureFormErrorCode,
  mealFormSchema,
  toDayInput,
  toMealInput,
} from '../structure-forms';

const codes = (result: { success: boolean; error?: { issues: { message: string }[] } }) =>
  result.success ? [] : (result.error?.issues.map((issue) => issue.message) ?? []);

describe('día', () => {
  it('el nombre es opcional: vacío o de espacios es «sin nombre» (null)', () => {
    expect(toDayInput({ name: '' })).toEqual({ name: null });
    expect(toDayInput({ name: '   ' })).toEqual({ name: null });
  });

  it('guarda el nombre sin espacios de más', () => {
    expect(toDayInput({ name: '  Lunes ' })).toEqual({ name: 'Lunes' });
  });

  it('llega a 80 caracteres (contados como la base, un emoji es uno) y con uno más es demasiado largo', () => {
    expect(toDayInput({ name: 'a'.repeat(DAY_NAME_MAX_LENGTH) })).not.toBeNull();
    expect(toDayInput({ name: '🥗'.repeat(DAY_NAME_MAX_LENGTH) })).not.toBeNull();
    const tooLong = { name: 'a'.repeat(DAY_NAME_MAX_LENGTH + 1) };
    expect(toDayInput(tooLong)).toBeNull();
    expect(codes(dayFormSchema.safeParse(tooLong))).toEqual(['dayNameTooLong']);
  });
});

describe('comida', () => {
  it('exige elegir el tipo', () => {
    const values = { mealType: '' as const, label: '' };
    expect(toMealInput(values)).toBeNull();
    expect(codes(mealFormSchema.safeParse(values))).toEqual(['mealTypeRequired']);
  });

  it('el nombre es opcional y se guarda recortado', () => {
    expect(toMealInput({ mealType: 'lunch', label: '' })).toEqual({
      mealType: 'lunch',
      label: null,
    });
    expect(toMealInput({ mealType: 'snack', label: '  Pre-entreno ' })).toEqual({
      mealType: 'snack',
      label: 'Pre-entreno',
    });
  });

  it('el nombre llega a 80 caracteres; con uno más es demasiado largo', () => {
    expect(
      toMealInput({ mealType: 'lunch', label: 'a'.repeat(MEAL_LABEL_MAX_LENGTH) }),
    ).not.toBeNull();
    const tooLong = { mealType: 'lunch' as const, label: 'a'.repeat(MEAL_LABEL_MAX_LENGTH + 1) };
    expect(toMealInput(tooLong)).toBeNull();
    expect(codes(mealFormSchema.safeParse(tooLong))).toEqual(['mealLabelTooLong']);
  });
});

describe('isStructureFormErrorCode', () => {
  it('reconoce los códigos del esquema y nada más', () => {
    for (const code of STRUCTURE_FORM_ERROR_CODES) {
      expect(isStructureFormErrorCode(code)).toBe(true);
    }
    expect(isStructureFormErrorCode('Required')).toBe(false);
  });
});
