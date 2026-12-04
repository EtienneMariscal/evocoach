import {
  DEVIATION_TOLERANCE_PERCENT,
  EMPTY_TARGETS_FORM,
  KCAL_TARGET_MAX,
  MACRO_TARGET_MAX,
  NO_TARGETS,
  TARGETS_FORM_ERROR_CODES,
  hasTargets,
  isTargetsFormErrorCode,
  targetDeviations,
  targetToText,
  targetsFormSchema,
  targetsToForm,
  toTargets,
  type DietTargets,
  type TargetsFormValues,
} from '../diet-targets';

const form = (overrides: Partial<TargetsFormValues> = {}): TargetsFormValues => ({
  ...EMPTY_TARGETS_FORM,
  ...overrides,
});

/** El primer error del esquema: el campo y el código. */
function firstIssue(values: TargetsFormValues) {
  const result = targetsFormSchema.safeParse(values);
  const issue = result.success ? undefined : result.error.issues[0];
  return issue === undefined ? null : { field: issue.path[0], code: issue.message };
}

const totals = (kcal: number, proteinG = 0, carbsG = 0, fatG = 0) => ({
  kcal,
  proteinG,
  carbsG,
  fatG,
});

describe('hasTargets', () => {
  it('sin ninguno fijado no hay; con uno solo (aunque sea 0) sí', () => {
    expect(hasTargets(NO_TARGETS)).toBe(false);
    expect(hasTargets({ ...NO_TARGETS, fatG: 60 })).toBe(true);
    expect(hasTargets({ ...NO_TARGETS, kcal: 0 })).toBe(true);
  });
});

describe('formulario de objetivos', () => {
  it('todo vacío es válido y significa «sin objetivos»', () => {
    expect(firstIssue(EMPTY_TARGETS_FORM)).toBeNull();
    expect(toTargets(EMPTY_TARGETS_FORM)).toEqual(NO_TARGETS);
    expect(toTargets(form({ kcal: '   ' }))).toEqual(NO_TARGETS);
  });

  it('acepta coma o punto decimal, cada campo por separado', () => {
    expect(
      toTargets(form({ kcal: '2000', proteinG: '150,5', carbsG: '.5', fatG: '60.5' })),
    ).toEqual({ kcal: 2000, proteinG: 150.5, carbsG: 0.5, fatG: 60.5 });
    expect(toTargets(form({ proteinG: '120' }))).toEqual({ ...NO_TARGETS, proteinG: 120 });
  });

  it('un cero es un objetivo válido (no es «vacío»)', () => {
    expect(toTargets(form({ fatG: '0' }))).toEqual({ ...NO_TARGETS, fatG: 0 });
  });

  it('redondea el segundo decimal como numeric(6, 1), con el empate hacia arriba', () => {
    expect(toTargets(form({ proteinG: '72,25' }))?.proteinG).toBe(72.3);
    expect(toTargets(form({ proteinG: '72,24' }))?.proteinG).toBe(72.2);
  });

  it('un texto que no es un número es targetInvalid, también con signo o letras', () => {
    expect(firstIssue(form({ kcal: 'mucho' }))).toEqual({ field: 'kcal', code: 'targetInvalid' });
    expect(firstIssue(form({ proteinG: '-5' }))).toEqual({
      field: 'proteinG',
      code: 'targetInvalid',
    });
    expect(firstIssue(form({ fatG: '1,2,3' }))).toEqual({ field: 'fatG', code: 'targetInvalid' });
    expect(toTargets(form({ kcal: 'mucho' }))).toBeNull();
  });

  it('las kcal admiten hasta 10 000 (la restricción de la base) y no más', () => {
    expect(KCAL_TARGET_MAX).toBe(10_000);
    expect(toTargets(form({ kcal: '10000' }))?.kcal).toBe(10_000);
    expect(firstIssue(form({ kcal: '10000,1' }))).toEqual({
      field: 'kcal',
      code: 'kcalTargetRange',
    });
  });

  it('cada macro admite hasta 1000 g y no más, con su propio campo en el error', () => {
    expect(MACRO_TARGET_MAX).toBe(1_000);
    expect(toTargets(form({ carbsG: '1000' }))?.carbsG).toBe(1_000);
    for (const field of ['proteinG', 'carbsG', 'fatG'] as const) {
      expect(firstIssue(form({ [field]: '1000,1' }))).toEqual({ field, code: 'macroTargetRange' });
    }
  });

  it('solo un campo mal escrito impide guardar, aunque los demás estén bien', () => {
    expect(toTargets(form({ kcal: '2000', proteinG: 'x' }))).toBeNull();
  });

  it('los códigos de error son los tres de la lista, y solo esos', () => {
    expect(TARGETS_FORM_ERROR_CODES).toEqual([
      'targetInvalid',
      'kcalTargetRange',
      'macroTargetRange',
    ]);
    expect(isTargetsFormErrorCode('kcalTargetRange')).toBe(true);
    expect(isTargetsFormErrorCode('quantityRange')).toBe(false);
    expect(isTargetsFormErrorCode(undefined)).toBe(false);
  });
});

describe('targetToText / targetsToForm', () => {
  it('escribe con coma decimal y sin separador de miles ni ceros de relleno', () => {
    expect(targetToText(null)).toBe('');
    expect(targetToText(2000)).toBe('2000');
    expect(targetToText(72.5)).toBe('72,5');
    expect(targetToText(0)).toBe('0');
  });

  it('un objetivo de 10 000 vuelve a leerse como 10 000 (con «10.000» se leería 10)', () => {
    expect(targetToText(10_000)).toBe('10000');
    const targets: DietTargets = { kcal: 10_000, proteinG: 0.1, carbsG: 1000, fatG: null };
    expect(toTargets(targetsToForm(targets))).toEqual(targets);
  });

  it('sin objetivos deja los cuatro campos vacíos', () => {
    expect(targetsToForm(NO_TARGETS)).toEqual(EMPTY_TARGETS_FORM);
  });
});

describe('targetDeviations', () => {
  const TARGETS: DietTargets = { kcal: 2000, proteinG: 150, carbsG: 200, fatG: 60 };

  it('la tolerancia es un ±5 % del propio objetivo', () => {
    expect(DEVIATION_TOLERANCE_PERCENT).toBe(5);
  });

  it('un día que clava los objetivos no tiene desviaciones', () => {
    expect(targetDeviations(totals(2000, 150, 200, 60), TARGETS)).toEqual([]);
  });

  it('JUSTO en el límite (±5 %) está dentro, y un céntimo más, fuera', () => {
    expect(targetDeviations(totals(2100), { ...NO_TARGETS, kcal: 2000 })).toEqual([]);
    expect(targetDeviations(totals(1900), { ...NO_TARGETS, kcal: 2000 })).toEqual([]);
    expect(targetDeviations(totals(2100.01), { ...NO_TARGETS, kcal: 2000 })).toHaveLength(1);
    expect(targetDeviations(totals(1899.99), { ...NO_TARGETS, kcal: 2000 })).toHaveLength(1);
  });

  it('dice si se queda por debajo o se pasa, con lo que se aparta exacto a la centésima', () => {
    expect(targetDeviations(totals(1850), { ...NO_TARGETS, kcal: 2000 })).toEqual([
      { metric: 'kcal', direction: 'under', target: 2000, actual: 1850, difference: 150 },
    ]);
    expect(targetDeviations(totals(0, 162.55), { ...NO_TARGETS, proteinG: 150 })).toEqual([
      { metric: 'proteinG', direction: 'over', target: 150, actual: 162.55, difference: 12.55 },
    ]);
  });

  it('no usa coma flotante: 0,1 + 0,2 frente a un objetivo de 0,3 no se desvía', () => {
    // 0,1 + 0,2 = 0,30000000000000004 en coma flotante: el límite tiene que ser exacto.
    expect(targetDeviations(totals(0, 0.1 + 0.2), { ...NO_TARGETS, proteinG: 0.3 })).toEqual([]);
  });

  it('las métricas sin objetivo no se comparan, aunque el día esté lejos', () => {
    expect(targetDeviations(totals(9999, 999, 999, 999), NO_TARGETS)).toEqual([]);
    const only = targetDeviations(totals(0, 0, 0, 0), { ...NO_TARGETS, carbsG: 200 });
    expect(only.map((d) => d.metric)).toEqual(['carbsG']);
  });

  it('con un objetivo de 0 no se tolera nada: cualquier cantidad es pasarse', () => {
    expect(targetDeviations(totals(0, 0, 0, 0), { ...NO_TARGETS, fatG: 0 })).toEqual([]);
    expect(targetDeviations(totals(0, 0, 0, 0.01), { ...NO_TARGETS, fatG: 0 })).toEqual([
      { metric: 'fatG', direction: 'over', target: 0, actual: 0.01, difference: 0.01 },
    ]);
  });

  it('devuelve las desviaciones por orden: kcal, proteínas, carbohidratos y grasas', () => {
    const found = targetDeviations(totals(3000, 10, 400, 5), TARGETS);

    expect(found.map((d) => [d.metric, d.direction])).toEqual([
      ['kcal', 'over'],
      ['proteinG', 'under'],
      ['carbsG', 'over'],
      ['fatG', 'under'],
    ]);
  });
});
