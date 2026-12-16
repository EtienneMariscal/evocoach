import {
  EMPTY_FEEDBACK_FORM,
  FEEDBACK_ERROR_CODES,
  FEEDBACK_MAX_LENGTH,
  feedbackFormSchema,
  isFeedbackErrorCode,
  toFeedback,
} from '../feedback-form';

const errorOf = (feedback: string): string | undefined => {
  const result = feedbackFormSchema.safeParse({ feedback });
  return result.success ? undefined : result.error.issues[0]?.message;
};

describe('feedbackFormSchema', () => {
  it('el comentario es opcional: vacío o en blanco vale', () => {
    expect(errorOf('')).toBeUndefined();
    expect(errorOf('   ')).toBeUndefined();
    expect(errorOf('\n\t ')).toBeUndefined();
  });

  it('un comentario con texto vale', () => {
    expect(errorOf('Buen trabajo')).toBeUndefined();
    expect(errorOf('  Buen trabajo  ')).toBeUndefined();
  });

  it('el tope son 2000 caracteres, contados sin los espacios de los extremos', () => {
    expect(errorOf('a'.repeat(FEEDBACK_MAX_LENGTH))).toBeUndefined();
    expect(errorOf(`  ${'a'.repeat(FEEDBACK_MAX_LENGTH)}  `)).toBeUndefined();
    expect(errorOf('a'.repeat(FEEDBACK_MAX_LENGTH + 1))).toBe('tooLong');
  });

  it('el tope son 2000 caracteres justos (en cifras, no con la constante)', () => {
    expect(FEEDBACK_MAX_LENGTH).toBe(2000);
    expect(errorOf('a'.repeat(2000))).toBeUndefined();
    expect(errorOf('a'.repeat(2001))).toBe('tooLong');
  });

  it('se cuentan caracteres, no unidades UTF-16: un emoji cuenta uno', () => {
    expect(errorOf('😀'.repeat(FEEDBACK_MAX_LENGTH))).toBeUndefined();
    expect(errorOf('😀'.repeat(FEEDBACK_MAX_LENGTH + 1))).toBe('tooLong');
  });

  it('un comentario con solo caracteres invisibles no vale', () => {
    expect(errorOf('⠀⠀')).toBe('invisible');
    expect(errorOf('ㅤ')).toBe('invisible');
    expect(errorOf('​')).toBe('invisible');
  });

  it('un invisible junto a texto sí vale', () => {
    expect(errorOf('​Hola')).toBeUndefined();
  });
});

describe('toFeedback', () => {
  it('quita los espacios de los extremos y respeta lo de dentro', () => {
    expect(toFeedback({ feedback: '  Hola,\n  buen trabajo.  ' })).toBe('Hola,\n  buen trabajo.');
  });

  it('vacío o en blanco es «sin comentario» (null)', () => {
    expect(toFeedback(EMPTY_FEEDBACK_FORM)).toBeNull();
    expect(toFeedback({ feedback: ' \n\t ' })).toBeNull();
  });
});

describe('isFeedbackErrorCode', () => {
  it('reconoce solo sus códigos', () => {
    for (const code of FEEDBACK_ERROR_CODES) {
      expect(isFeedbackErrorCode(code)).toBe(true);
    }
    expect(isFeedbackErrorCode('nameRequired')).toBe(false);
    expect(isFeedbackErrorCode(undefined)).toBe(false);
    expect(isFeedbackErrorCode(3)).toBe(false);
  });

  it('son los dos que tiene el formulario', () => {
    expect([...FEEDBACK_ERROR_CODES]).toEqual(['tooLong', 'invisible']);
  });
});
