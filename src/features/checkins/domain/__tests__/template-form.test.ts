import {
  TEMPLATE_NAME_MAX_LENGTH,
  isTemplateFormErrorCode,
  templateFormSchema,
  toTemplateName,
} from '../template-form';

describe('toTemplateName', () => {
  it('quita los espacios de más', () => {
    expect(toTemplateName({ name: '  Semanal  ' })).toBe('Semanal');
  });

  it('un nombre vacío o de solo espacios no vale', () => {
    expect(toTemplateName({ name: '' })).toBeNull();
    expect(toTemplateName({ name: '   ' })).toBeNull();
  });

  it('el límite son 120 caracteres, no 120 unidades UTF-16', () => {
    expect(toTemplateName({ name: 'a'.repeat(TEMPLATE_NAME_MAX_LENGTH) })).not.toBeNull();
    expect(toTemplateName({ name: 'a'.repeat(TEMPLATE_NAME_MAX_LENGTH + 1) })).toBeNull();
    // Un emoji son dos unidades UTF-16 pero un solo carácter para la base.
    expect(toTemplateName({ name: '😀'.repeat(TEMPLATE_NAME_MAX_LENGTH) })).not.toBeNull();
    expect(toTemplateName({ name: '😀'.repeat(TEMPLATE_NAME_MAX_LENGTH + 1) })).toBeNull();
  });
});

describe('templateFormSchema', () => {
  it('da el código de cada fallo, no un texto', () => {
    const empty = templateFormSchema.safeParse({ name: ' ' });
    const long = templateFormSchema.safeParse({ name: 'a'.repeat(121) });

    expect(empty.success ? [] : empty.error.issues.map((issue) => issue.message)).toEqual([
      'nameRequired',
    ]);
    expect(long.success ? [] : long.error.issues.map((issue) => issue.message)).toEqual([
      'nameTooLong',
    ]);
  });
});

describe('isTemplateFormErrorCode', () => {
  it('reconoce los dos códigos y nada más', () => {
    expect(isTemplateFormErrorCode('nameRequired')).toBe(true);
    expect(isTemplateFormErrorCode('nameTooLong')).toBe(true);
    expect(isTemplateFormErrorCode('otro')).toBe(false);
    expect(isTemplateFormErrorCode(undefined)).toBe(false);
  });
});
