import { QUESTION_TYPES, type QuestionInput } from '../question';
import {
  EMPTY_QUESTION_FORM,
  QUESTION_FORM_ERROR_CODES,
  QUESTION_HELP_MAX_LENGTH,
  QUESTION_LABEL_MAX_LENGTH,
  QUESTION_NUMBER_LIMIT,
  QUESTION_OPTIONS_MAX,
  QUESTION_OPTION_MAX_LENGTH,
  QUESTION_TEXT_MAX_LENGTH,
  QUESTION_UNIT_MAX_LENGTH,
  isQuestionFormErrorCode,
  numberToText,
  parseOptions,
  questionFormSchema,
  questionToFormValues,
  toQuestionInput,
  type QuestionFormValues,
} from '../question-form';

function form(overrides: Partial<QuestionFormValues>): QuestionFormValues {
  return { ...EMPTY_QUESTION_FORM, label: '¿Cómo te encuentras?', ...overrides };
}

/** Los errores del esquema como `campo: código`, que es lo que enseña cada campo. */
function errorsOf(values: QuestionFormValues): string[] {
  const result = questionFormSchema.safeParse(values);
  return result.success
    ? []
    : result.error.issues.map((issue) => `${String(issue.path[0])}: ${issue.message}`);
}

describe('toQuestionInput · lo común a todos los tipos', () => {
  it('una escala solo lleva etiqueta, ayuda y obligatoria, con la configuración vacía', () => {
    expect(toQuestionInput(form({ type: 'scale', help: '  De 1 a 10  ', required: true }))).toEqual(
      {
        type: 'scale',
        label: '¿Cómo te encuentras?',
        help: 'De 1 a 10',
        required: true,
        config: {},
      },
    );
  });

  it('una ayuda vacía o de solo espacios es «sin ayuda» (null), no un texto vacío que la base rechaza', () => {
    expect(toQuestionInput(form({ type: 'yes_no', help: '' }))?.help).toBeNull();
    expect(toQuestionInput(form({ type: 'yes_no', help: '   ' }))?.help).toBeNull();
  });

  it('la etiqueta se guarda sin espacios de más y no puede quedar vacía', () => {
    expect(toQuestionInput(form({ type: 'yes_no', label: '  Hoy  ' }))?.label).toBe('Hoy');
    expect(toQuestionInput(form({ type: 'yes_no', label: '' }))).toBeNull();
    expect(toQuestionInput(form({ type: 'yes_no', label: '   ' }))).toBeNull();
    expect(errorsOf(form({ type: 'yes_no', label: ' ' }))).toEqual(['label: labelRequired']);
  });

  it('sin elegir el tipo no hay pregunta, y el error es del campo del tipo', () => {
    expect(toQuestionInput(form({ type: '' }))).toBeNull();
    expect(errorsOf(form({ type: '' }))).toEqual(['type: typeRequired']);
  });

  it('la etiqueta llega a 200 caracteres y la ayuda a 500 (caracteres, no unidades UTF-16)', () => {
    const base = { type: 'yes_no' } as const;
    expect(
      toQuestionInput(form({ ...base, label: 'a'.repeat(QUESTION_LABEL_MAX_LENGTH) })),
    ).not.toBeNull();
    expect(errorsOf(form({ ...base, label: 'a'.repeat(QUESTION_LABEL_MAX_LENGTH + 1) }))).toEqual([
      'label: labelTooLong',
    ]);
    expect(
      toQuestionInput(form({ ...base, label: '😀'.repeat(QUESTION_LABEL_MAX_LENGTH) })),
    ).not.toBeNull();
    expect(
      toQuestionInput(form({ ...base, help: 'a'.repeat(QUESTION_HELP_MAX_LENGTH) })),
    ).not.toBeNull();
    expect(errorsOf(form({ ...base, help: 'a'.repeat(QUESTION_HELP_MAX_LENGTH + 1) }))).toEqual([
      'help: helpTooLong',
    ]);
  });

  it('varios errores a la vez salen cada uno en su campo', () => {
    expect(errorsOf(form({ type: 'number', label: '', min: 'x', unit: 'u'.repeat(21) }))).toEqual([
      'label: labelRequired',
      'min: minInvalid',
      'unit: unitTooLong',
    ]);
  });

  it('los campos de otro tipo se ignoran: no se validan ni se guardan', () => {
    const input = toQuestionInput(
      form({ type: 'yes_no', min: 'basura', options: 'solo una', maxLength: 'x', unit: 'kg' }),
    );

    expect(input?.config).toEqual({});
  });

  it('todos los tipos del formulario existen en el esquema', () => {
    for (const type of QUESTION_TYPES) {
      const values =
        type === 'single_choice' || type === 'multi_choice'
          ? form({ type, options: 'Sí\nNo' })
          : form({ type });
      expect(errorsOf(values)).toEqual([]);
    }
  });
});

describe('toQuestionInput · numérica', () => {
  it('sin rango ni unidad, la configuración queda vacía', () => {
    expect(toQuestionInput(form({ type: 'number' }))?.config).toEqual({});
  });

  it('lee mínimo, máximo, paso y unidad con coma o punto', () => {
    expect(
      toQuestionInput(
        form({ type: 'number', min: '30,5', max: '200.5', step: '0,25', unit: ' kg ' }),
      )?.config,
    ).toEqual({ min: 30.5, max: 200.5, step: 0.25, unit: 'kg' });
  });

  it('cada extremo es opcional por separado', () => {
    expect(toQuestionInput(form({ type: 'number', min: '0' }))?.config).toEqual({ min: 0 });
    expect(toQuestionInput(form({ type: 'number', max: '10' }))?.config).toEqual({ max: 10 });
  });

  it('el cero vale como mínimo, como máximo y los dos', () => {
    expect(toQuestionInput(form({ type: 'number', min: '0', max: '0' }))?.config).toEqual({
      min: 0,
      max: 0,
    });
  });

  it('un mínimo igual al máximo vale; mayor, no (el error es del máximo)', () => {
    expect(toQuestionInput(form({ type: 'number', min: '5', max: '5' }))).not.toBeNull();
    expect(errorsOf(form({ type: 'number', min: '10', max: '5' }))).toEqual(['max: rangeOrder']);
    expect(errorsOf(form({ type: 'number', min: '5,01', max: '5' }))).toEqual(['max: rangeOrder']);
  });

  it('un extremo que no es un número no vale, cada uno con su error', () => {
    expect(errorsOf(form({ type: 'number', min: 'abc' }))).toEqual(['min: minInvalid']);
    expect(errorsOf(form({ type: 'number', max: '1,2,3' }))).toEqual(['max: maxInvalid']);
    expect(errorsOf(form({ type: 'number', min: '-5' }))).toEqual(['min: minInvalid']);
  });

  it('los extremos caben en la respuesta: menos de 100 000 000', () => {
    const justBelow = String(QUESTION_NUMBER_LIMIT - 1);
    expect(toQuestionInput(form({ type: 'number', max: justBelow }))?.config).toEqual({
      max: QUESTION_NUMBER_LIMIT - 1,
    });
    expect(errorsOf(form({ type: 'number', max: String(QUESTION_NUMBER_LIMIT) }))).toEqual([
      'max: maxInvalid',
    ]);
    expect(errorsOf(form({ type: 'number', min: String(QUESTION_NUMBER_LIMIT) }))).toEqual([
      'min: minInvalid',
    ]);
  });

  it('los extremos llevan como mucho dos decimales (como la base) y el paso, cuatro', () => {
    expect(toQuestionInput(form({ type: 'number', min: '1,005' }))?.config).toEqual({ min: 1.01 });
    expect(toQuestionInput(form({ type: 'number', step: '0,0001' }))?.config).toEqual({
      step: 0.0001,
    });
    expect(toQuestionInput(form({ type: 'number', step: '0,00015' }))?.config).toEqual({
      step: 0.0002,
    });
  });

  it('el paso no baja de 0,0001 ni es cero ni letras', () => {
    expect(errorsOf(form({ type: 'number', step: '0' }))).toEqual(['step: stepInvalid']);
    expect(errorsOf(form({ type: 'number', step: '0,00004' }))).toEqual(['step: stepInvalid']);
    expect(errorsOf(form({ type: 'number', step: 'x' }))).toEqual(['step: stepInvalid']);
    expect(errorsOf(form({ type: 'number', step: String(QUESTION_NUMBER_LIMIT) }))).toEqual([
      'step: stepInvalid',
    ]);
  });

  it('la unidad llega a 20 caracteres y una unidad vacía se omite', () => {
    expect(
      toQuestionInput(form({ type: 'number', unit: 'u'.repeat(QUESTION_UNIT_MAX_LENGTH) }))?.config
        .unit,
    ).toBe('u'.repeat(QUESTION_UNIT_MAX_LENGTH));
    expect(
      errorsOf(form({ type: 'number', unit: 'u'.repeat(QUESTION_UNIT_MAX_LENGTH + 1) })),
    ).toEqual(['unit: unitTooLong']);
    expect(toQuestionInput(form({ type: 'number', unit: '   ' }))?.config).toEqual({});
  });
});

describe('toQuestionInput · opción única y múltiple', () => {
  it.each(['single_choice', 'multi_choice'] as const)(
    '%s: una opción por línea, sin espacios ni líneas vacías',
    (type) => {
      expect(
        toQuestionInput(form({ type, options: '  Bien \n\nRegular\r\n  Mal  \n' }))?.config,
      ).toEqual({ options: ['Bien', 'Regular', 'Mal'] });
    },
  );

  it('hacen falta al menos dos opciones', () => {
    expect(errorsOf(form({ type: 'single_choice', options: '' }))).toEqual([
      'options: optionsTooFew',
    ]);
    expect(errorsOf(form({ type: 'single_choice', options: 'Solo una\n\n  ' }))).toEqual([
      'options: optionsTooFew',
    ]);
    expect(toQuestionInput(form({ type: 'single_choice', options: 'A\nB' }))).not.toBeNull();
  });

  it('como mucho 20', () => {
    const twenty = Array.from({ length: QUESTION_OPTIONS_MAX }, (_, i) => `Op ${String(i)}`);
    expect(
      toQuestionInput(form({ type: 'multi_choice', options: twenty.join('\n') }))?.config.options,
    ).toHaveLength(QUESTION_OPTIONS_MAX);
    expect(
      errorsOf(form({ type: 'multi_choice', options: [...twenty, 'Una más'].join('\n') })),
    ).toEqual(['options: optionsTooMany']);
  });

  it('cada opción llega a 80 caracteres', () => {
    const long = 'o'.repeat(QUESTION_OPTION_MAX_LENGTH);
    expect(toQuestionInput(form({ type: 'single_choice', options: `${long}\nB` }))).not.toBeNull();
    expect(errorsOf(form({ type: 'single_choice', options: `${long}x\nB` }))).toEqual([
      'options: optionTooLong',
    ]);
  });

  it('no puede haber dos iguales (la base cuenta las distintas); mayúsculas distintas son distintas', () => {
    expect(errorsOf(form({ type: 'single_choice', options: 'Sí\nNo\nSí' }))).toEqual([
      'options: optionsDuplicated',
    ]);
    expect(errorsOf(form({ type: 'single_choice', options: ' Sí \nSí' }))).toEqual([
      'options: optionsDuplicated',
    ]);
    expect(toQuestionInput(form({ type: 'single_choice', options: 'Sí\nsí' }))).not.toBeNull();
  });
});

describe('toQuestionInput · texto', () => {
  it('sin máximo propio, la configuración queda vacía (la base pone 2000 al responder)', () => {
    expect(toQuestionInput(form({ type: 'text' }))?.config).toEqual({});
    expect(toQuestionInput(form({ type: 'text', maxLength: '  ' }))?.config).toEqual({});
  });

  it('el máximo va de 1 a 2000, entero', () => {
    expect(toQuestionInput(form({ type: 'text', maxLength: '1' }))?.config).toEqual({
      max_length: 1,
    });
    expect(
      toQuestionInput(form({ type: 'text', maxLength: String(QUESTION_TEXT_MAX_LENGTH) }))?.config,
    ).toEqual({ max_length: QUESTION_TEXT_MAX_LENGTH });
    expect(errorsOf(form({ type: 'text', maxLength: '0' }))).toEqual([
      'maxLength: maxLengthInvalid',
    ]);
    expect(errorsOf(form({ type: 'text', maxLength: '2001' }))).toEqual([
      'maxLength: maxLengthInvalid',
    ]);
    expect(errorsOf(form({ type: 'text', maxLength: '12345' }))).toEqual([
      'maxLength: maxLengthInvalid',
    ]);
    expect(errorsOf(form({ type: 'text', maxLength: '10,5' }))).toEqual([
      'maxLength: maxLengthInvalid',
    ]);
    expect(errorsOf(form({ type: 'text', maxLength: '-3' }))).toEqual([
      'maxLength: maxLengthInvalid',
    ]);
    expect(errorsOf(form({ type: 'text', maxLength: 'abc' }))).toEqual([
      'maxLength: maxLengthInvalid',
    ]);
  });
});

describe('parseOptions y numberToText', () => {
  it('parseOptions parte por líneas (también con \\r\\n), recorta y descarta las vacías', () => {
    expect(parseOptions('a\r\n b \n\n   \nc')).toEqual(['a', 'b', 'c']);
    expect(parseOptions('')).toEqual([]);
  });

  it('numberToText usa coma y no agrupa miles (que se releería mal)', () => {
    expect(numberToText(72.5)).toBe('72,5');
    expect(numberToText(10000)).toBe('10000');
    expect(numberToText(0.0001)).toBe('0,0001');
    expect(numberToText(0)).toBe('0');
  });
});

describe('questionToFormValues · lo contrario de toQuestionInput', () => {
  const inputs: readonly QuestionInput[] = [
    { type: 'scale', label: 'Ánimo', help: null, required: true, config: {} },
    { type: 'yes_no', label: 'Dolor', help: 'En alguna zona', required: false, config: {} },
    {
      type: 'number',
      label: 'Peso',
      help: null,
      required: true,
      config: { min: 30, max: 200.5, step: 0.1, unit: 'kg' },
    },
    { type: 'number', label: 'Pasos', help: null, required: false, config: {} },
    {
      type: 'single_choice',
      label: 'Sueño',
      help: null,
      required: false,
      config: { options: ['Bien', 'Regular'] },
    },
    {
      type: 'multi_choice',
      label: 'Comidas',
      help: 'Marca las que hagas',
      required: true,
      config: { options: ['Desayuno', 'Comida', 'Cena'] },
    },
    { type: 'text', label: 'Notas', help: null, required: false, config: { max_length: 300 } },
    { type: 'text', label: 'Más', help: null, required: false, config: {} },
  ];

  it.each(inputs)('$type «$label»: editar y guardar sin tocar nada devuelve lo mismo', (input) => {
    expect(toQuestionInput(questionToFormValues(input))).toEqual(input);
  });

  it('rellena los campos de texto: coma decimal, una opción por línea, ayuda vacía si no hay', () => {
    expect(
      questionToFormValues({
        type: 'number',
        label: 'Peso',
        help: null,
        required: true,
        config: { min: 30, max: 200.5, step: 0.25, unit: 'kg' },
      }),
    ).toEqual({
      ...EMPTY_QUESTION_FORM,
      type: 'number',
      label: 'Peso',
      required: true,
      min: '30',
      max: '200,5',
      step: '0,25',
      unit: 'kg',
    });
    expect(
      questionToFormValues({
        type: 'multi_choice',
        label: 'Comidas',
        help: 'Ayuda',
        required: false,
        config: { options: ['A', 'B'] },
      }),
    ).toEqual({
      ...EMPTY_QUESTION_FORM,
      type: 'multi_choice',
      label: 'Comidas',
      help: 'Ayuda',
      options: 'A\nB',
    });
    expect(
      questionToFormValues({
        type: 'text',
        label: 'Notas',
        help: null,
        required: false,
        config: { max_length: 300 },
      }).maxLength,
    ).toBe('300');
  });
});

describe('isQuestionFormErrorCode', () => {
  it('reconoce todos sus códigos y nada más', () => {
    for (const code of QUESTION_FORM_ERROR_CODES) {
      expect(isQuestionFormErrorCode(code)).toBe(true);
    }
    expect(isQuestionFormErrorCode('otro')).toBe(false);
    expect(isQuestionFormErrorCode(undefined)).toBe(false);
  });
});
