import {
  ANSWER_ERROR_CODES,
  NUMBER_ANSWER_DECIMALS,
  SCALE_MAX,
  SCALE_MIN,
  SCALE_VALUES,
  TEXT_ANSWER_MAX_LENGTH,
  answerError,
  checkinFormSchema,
  emptyField,
  emptyFields,
  fieldsFromDraft,
  isAnswerErrorCode,
  toAnswers,
} from '../answers';
import { QUESTION_TYPES, type CheckinQuestion } from '../question';

let counter = 0;
function question(
  overrides: Partial<CheckinQuestion> & Pick<CheckinQuestion, 'type'>,
): CheckinQuestion {
  counter += 1;
  return {
    id: `q-${String(counter)}`,
    templateId: 't-1',
    position: counter,
    label: 'Pregunta',
    help: null,
    required: false,
    config: {},
    ...overrides,
  };
}

const optional = (overrides: Partial<CheckinQuestion> & Pick<CheckinQuestion, 'type'>) =>
  question({ ...overrides, required: false });
const required = (overrides: Partial<CheckinQuestion> & Pick<CheckinQuestion, 'type'>) =>
  question({ ...overrides, required: true });

describe('constantes', () => {
  it('la escala va de 1 a 10 y los valores salen ordenados', () => {
    expect(SCALE_MIN).toBe(1);
    expect(SCALE_MAX).toBe(10);
    expect(SCALE_VALUES).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it('una respuesta numérica guarda cuatro decimales y un texto, 2000 caracteres', () => {
    expect(NUMBER_ANSWER_DECIMALS).toBe(4);
    expect(TEXT_ANSWER_MAX_LENGTH).toBe(2000);
  });

  it('reconoce sus códigos de error', () => {
    for (const code of ANSWER_ERROR_CODES) {
      expect(isAnswerErrorCode(code)).toBe(true);
    }
    expect(isAnswerErrorCode('otro')).toBe(false);
    expect(isAnswerErrorCode(undefined)).toBe(false);
    expect(isAnswerErrorCode(3)).toBe(false);
  });
});

describe('campos vacíos', () => {
  it('cada tipo tiene el suyo', () => {
    expect(emptyField('scale')).toBeNull();
    expect(emptyField('yes_no')).toBeNull();
    expect(emptyField('single_choice')).toBeNull();
    expect(emptyField('number')).toBe('');
    expect(emptyField('text')).toBe('');
    expect(emptyField('multi_choice')).toEqual([]);
  });

  it('uno por pregunta, con su id', () => {
    const questions = QUESTION_TYPES.map((type) => optional({ type }));
    const fields = emptyFields(questions);
    expect(Object.keys(fields)).toEqual(questions.map((item) => item.id));
    for (const item of questions) {
      expect(fields[item.id]).toEqual(emptyField(item.type));
    }
  });

  it('el de opción múltiple no comparte la lista entre preguntas ni entre llamadas', () => {
    const [a, b] = [optional({ type: 'multi_choice' }), optional({ type: 'multi_choice' })];
    const fields = emptyFields([a, b]);
    expect(fields[a.id]).not.toBe(fields[b.id]);
    expect(emptyField('multi_choice')).not.toBe(emptyField('multi_choice'));
  });
});

describe('fieldsFromDraft', () => {
  const scale = optional({ type: 'scale' });
  const num = optional({ type: 'number' });
  const yesNo = optional({ type: 'yes_no' });
  const single = optional({ type: 'single_choice', config: { options: ['A', 'B'] } });
  const multi = optional({ type: 'multi_choice', config: { options: ['A', 'B'] } });
  const text = optional({ type: 'text' });
  const all = [scale, num, yesNo, single, multi, text];

  it('conserva lo que tiene la forma de su pregunta', () => {
    const raw = {
      [scale.id]: 7,
      [num.id]: '72,5',
      [yesNo.id]: false,
      [single.id]: 'B',
      [multi.id]: ['A', 'B'],
      [text.id]: 'Bien',
    };
    expect(fieldsFromDraft(all, raw)).toEqual(raw);
  });

  it('acepta el valor vacío de cada tipo', () => {
    const raw = {
      [scale.id]: null,
      [num.id]: '',
      [yesNo.id]: null,
      [single.id]: null,
      [multi.id]: [],
      [text.id]: '',
    };
    expect(fieldsFromDraft(all, raw)).toEqual(raw);
  });

  it('lo que tiene otra forma se queda vacío', () => {
    const raw = {
      [scale.id]: '7',
      [num.id]: 72,
      [yesNo.id]: 'sí',
      [single.id]: 1,
      [multi.id]: ['A', 2],
      [text.id]: null,
    };
    expect(fieldsFromDraft(all, raw)).toEqual(emptyFields(all));
  });

  it('una opción múltiple que no es una lista se queda vacía', () => {
    expect(fieldsFromDraft([multi], { [multi.id]: 'A' })).toEqual({ [multi.id]: [] });
  });

  it('descarta las preguntas que ya no están y rellena las que faltan', () => {
    const fields = fieldsFromDraft([scale, text], { [scale.id]: 4, borrada: 'x' });
    expect(fields).toEqual({ [scale.id]: 4, [text.id]: '' });
  });

  it.each([null, undefined, 'texto', 7, true])(
    'un borrador que no es un objeto (%p) deja todo vacío',
    (raw) => {
      expect(fieldsFromDraft(all, raw)).toEqual(emptyFields(all));
    },
  );
});

describe('answerError', () => {
  describe('un valor con otra forma que la del tipo (un borrador de otra versión, un campo roto)', () => {
    // Cuenta como sin responder, no como una respuesta inválida: la persona no ha escrito nada que corregir.
    it.each([
      ['scale', '7'],
      ['scale', true],
      ['number', 72],
      ['number', null],
      ['yes_no', 1],
      ['yes_no', 'sí'],
      ['single_choice', 5],
      ['single_choice', ['A']],
      ['multi_choice', 'A'],
      ['multi_choice', [1, 2]],
      ['multi_choice', null],
      ['text', 5],
      ['text', null],
      ['text', ['hola']],
    ] as const)('%s con %p: sin responder', (type, value) => {
      const config =
        type === 'single_choice' || type === 'multi_choice' ? { options: ['A', 'B'] } : {};
      expect(answerError(optional({ type, config }), value)).toBeNull();
      expect(answerError(required({ type, config }), value)).toBe('required');
      expect(toAnswers([optional({ type, config })], { x: value })).toEqual([]);
    });

    it('un campo que el formulario aún no registró (undefined) también', () => {
      expect(answerError(optional({ type: 'scale' }), undefined)).toBeNull();
      expect(answerError(required({ type: 'scale' }), undefined)).toBe('required');
    });
  });

  describe('escala', () => {
    it('acepta del 1 al 10', () => {
      for (const value of SCALE_VALUES) {
        expect(answerError(required({ type: 'scale' }), value)).toBeNull();
      }
    });

    it.each([0, 11, -1, 5.5, Number.NaN, Infinity])('rechaza %p', (value) => {
      expect(answerError(optional({ type: 'scale' }), value)).toBe('scaleInvalid');
    });

    it('sin respuesta: error solo si es obligatoria', () => {
      expect(answerError(optional({ type: 'scale' }), null)).toBeNull();
      expect(answerError(required({ type: 'scale' }), null)).toBe('required');
    });
  });

  describe('número', () => {
    it('sin respuesta: error solo si es obligatoria (también con solo espacios)', () => {
      expect(answerError(optional({ type: 'number' }), '')).toBeNull();
      expect(answerError(optional({ type: 'number' }), '   ')).toBeNull();
      expect(answerError(required({ type: 'number' }), '')).toBe('required');
      expect(answerError(required({ type: 'number' }), '   ')).toBe('required');
    });

    it('lee coma o punto', () => {
      expect(answerError(required({ type: 'number' }), '72,5')).toBeNull();
      expect(answerError(required({ type: 'number' }), '72.5')).toBeNull();
      expect(answerError(required({ type: 'number' }), ' 0 ')).toBeNull();
    });

    it.each(['abc', '-3', '1e3', '1,2,3', '12 3', '1.000,5'])('rechaza %p', (text) => {
      expect(answerError(optional({ type: 'number' }), text)).toBe('numberInvalid');
    });

    it('rechaza lo que no cabe en numeric(12, 4): 100 000 000 o más', () => {
      expect(answerError(optional({ type: 'number' }), '100000000')).toBe('numberInvalid');
      expect(answerError(optional({ type: 'number' }), '99999999,9999')).toBeNull();
    });

    it('respeta el mínimo y el máximo, con los extremos incluidos', () => {
      const bounded = optional({ type: 'number', config: { min: 30, max: 200 } });
      expect(answerError(bounded, '29,99')).toBe('numberTooLow');
      expect(answerError(bounded, '30')).toBeNull();
      expect(answerError(bounded, '200')).toBeNull();
      expect(answerError(bounded, '200,01')).toBe('numberTooHigh');
    });

    it('un solo extremo vale solo para su lado', () => {
      expect(answerError(optional({ type: 'number', config: { min: 5 } }), '1000')).toBeNull();
      expect(answerError(optional({ type: 'number', config: { min: 5 } }), '4')).toBe(
        'numberTooLow',
      );
      expect(answerError(optional({ type: 'number', config: { max: 5 } }), '0')).toBeNull();
      expect(answerError(optional({ type: 'number', config: { max: 5 } }), '6')).toBe(
        'numberTooHigh',
      );
    });

    it('un cero con mínimo cero es válido', () => {
      expect(answerError(optional({ type: 'number', config: { min: 0 } }), '0')).toBeNull();
    });

    it('compara el valor redondeado a cuatro decimales, como la base de datos', () => {
      const bounded = optional({ type: 'number', config: { min: 2.5, max: 2.6 } });
      expect(answerError(bounded, '2,49996')).toBeNull(); // 2,5000
      expect(answerError(bounded, '2,49994')).toBe('numberTooLow'); // 2,4999
      expect(answerError(bounded, '2,60004')).toBeNull(); // 2,6000
      expect(answerError(bounded, '2,60005')).toBe('numberTooHigh'); // 2,6001
    });

    it('un campo que no es texto cuenta como sin responder', () => {
      expect(answerError(required({ type: 'number' }), 5)).toBe('required');
      expect(answerError(optional({ type: 'number' }), 5)).toBeNull();
    });
  });

  describe('sí / no', () => {
    it('«no» es una respuesta', () => {
      expect(answerError(required({ type: 'yes_no' }), false)).toBeNull();
      expect(answerError(required({ type: 'yes_no' }), true)).toBeNull();
    });

    it('sin respuesta: error solo si es obligatoria', () => {
      expect(answerError(optional({ type: 'yes_no' }), null)).toBeNull();
      expect(answerError(required({ type: 'yes_no' }), null)).toBe('required');
      expect(answerError(required({ type: 'yes_no' }), undefined)).toBe('required');
    });
  });

  describe('opción única', () => {
    const options = { options: ['Poco', 'Normal', 'Mucho'] };

    it('acepta una de las opciones', () => {
      expect(
        answerError(required({ type: 'single_choice', config: options }), 'Normal'),
      ).toBeNull();
    });

    it('rechaza lo que no es una opción (también sin opciones)', () => {
      expect(answerError(optional({ type: 'single_choice', config: options }), 'Otra')).toBe(
        'choiceInvalid',
      );
      expect(answerError(optional({ type: 'single_choice', config: options }), 'normal')).toBe(
        'choiceInvalid',
      );
      expect(answerError(optional({ type: 'single_choice' }), 'Poco')).toBe('choiceInvalid');
    });

    it('sin respuesta: error solo si es obligatoria', () => {
      expect(answerError(optional({ type: 'single_choice', config: options }), null)).toBeNull();
      expect(answerError(optional({ type: 'single_choice', config: options }), '')).toBeNull();
      expect(answerError(required({ type: 'single_choice', config: options }), null)).toBe(
        'required',
      );
      expect(answerError(required({ type: 'single_choice', config: options }), '')).toBe(
        'required',
      );
    });
  });

  describe('opción múltiple', () => {
    const options = { options: ['A', 'B', 'C'] };

    it('acepta una o varias opciones', () => {
      expect(answerError(required({ type: 'multi_choice', config: options }), ['B'])).toBeNull();
      expect(
        answerError(required({ type: 'multi_choice', config: options }), ['C', 'A', 'B']),
      ).toBeNull();
    });

    it('rechaza una opción que no existe o repetida', () => {
      expect(answerError(optional({ type: 'multi_choice', config: options }), ['A', 'Z'])).toBe(
        'choiceInvalid',
      );
      expect(answerError(optional({ type: 'multi_choice', config: options }), ['A', 'A'])).toBe(
        'choiceInvalid',
      );
      expect(answerError(optional({ type: 'multi_choice' }), ['A'])).toBe('choiceInvalid');
    });

    it('sin elegir ninguna: error solo si es obligatoria', () => {
      expect(answerError(optional({ type: 'multi_choice', config: options }), [])).toBeNull();
      expect(answerError(required({ type: 'multi_choice', config: options }), [])).toBe('required');
    });
  });

  describe('texto', () => {
    it('sin respuesta: error solo si es obligatoria (espacios e invisibles no cuentan)', () => {
      for (const blank of ['', '   ', '\n\t', '​', ' 　', '﻿']) {
        expect(answerError(optional({ type: 'text' }), blank)).toBeNull();
        expect(answerError(required({ type: 'text' }), blank)).toBe('required');
      }
    });

    it('acepta un texto con algo visible', () => {
      expect(answerError(required({ type: 'text' }), 'Todo bien')).toBeNull();
      expect(answerError(required({ type: 'text' }), '  ¡Genial!  ')).toBeNull();
    });

    it('el tope de la pregunta cuenta caracteres, no unidades UTF-16', () => {
      const short = optional({ type: 'text', config: { max_length: 5 } });
      expect(answerError(short, 'abcde')).toBeNull();
      expect(answerError(short, 'abcdef')).toBe('textTooLong');
      expect(answerError(short, '😀😀😀😀😀')).toBeNull();
      expect(answerError(short, '😀😀😀😀😀😀')).toBe('textTooLong');
    });

    it('los espacios de los extremos no cuentan para el tope', () => {
      expect(
        answerError(optional({ type: 'text', config: { max_length: 5 } }), '  abcde  '),
      ).toBeNull();
    });

    it('sin tope propio vale el de 2000 caracteres', () => {
      expect(answerError(optional({ type: 'text' }), 'a'.repeat(2000))).toBeNull();
      expect(answerError(optional({ type: 'text' }), 'a'.repeat(2001))).toBe('textTooLong');
    });

    it('un campo que no es texto cuenta como sin responder', () => {
      expect(answerError(required({ type: 'text' }), 5)).toBe('required');
    });
  });
});

describe('checkinFormSchema', () => {
  const energy = required({ type: 'scale', label: 'Energía' });
  const weight = optional({ type: 'number', config: { min: 30, max: 200 } });
  const note = optional({ type: 'text' });
  const questions = [energy, weight, note];

  const issuesOf = (values: unknown) => {
    const result = checkinFormSchema(questions).safeParse(values);
    return result.success
      ? []
      : result.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`);
  };

  it('pasa con las obligatorias respondidas y las opcionales vacías', () => {
    expect(issuesOf({ answers: { [energy.id]: 8, [weight.id]: '', [note.id]: '' } })).toEqual([]);
  });

  it('da el código de cada campo, en la ruta de su pregunta', () => {
    expect(issuesOf({ answers: { [energy.id]: null, [weight.id]: '20', [note.id]: '' } })).toEqual([
      `answers.${energy.id}: required`,
      `answers.${weight.id}: numberTooLow`,
    ]);
  });

  it('una pregunta que falta en los valores se trata como sin responder', () => {
    expect(issuesOf({ answers: {} })).toEqual([`answers.${energy.id}: required`]);
  });

  it('devuelve solo los campos de las preguntas', () => {
    const result = checkinFormSchema(questions).safeParse({
      answers: { [energy.id]: 3, [weight.id]: '', [note.id]: '', otra: 'x' },
    });
    expect(result.success && Object.keys(result.data.answers)).toEqual([
      energy.id,
      weight.id,
      note.id,
    ]);
  });

  it('sin preguntas, el formulario vacío es válido', () => {
    expect(checkinFormSchema([]).safeParse({ answers: {} }).success).toBe(true);
  });
});

describe('toAnswers', () => {
  it('solo las preguntas respondidas, en el orden de las preguntas', () => {
    const energy = required({ type: 'scale' });
    const weight = optional({ type: 'number' });
    const slept = optional({ type: 'yes_no' });
    const note = optional({ type: 'text' });
    const answers = toAnswers([energy, weight, slept, note], {
      [note.id]: '  Muy bien  ',
      [slept.id]: false,
      [weight.id]: '72,5',
      [energy.id]: 9,
    });
    expect(answers).toEqual([
      { questionId: energy.id, value: 9 },
      { questionId: weight.id, value: 72.5 },
      { questionId: slept.id, value: false },
      { questionId: note.id, value: 'Muy bien' },
    ]);
  });

  it('deja fuera lo que está sin responder o no vale', () => {
    const scale = optional({ type: 'scale' });
    const num = optional({ type: 'number', config: { max: 10 } });
    const text = optional({ type: 'text' });
    const single = optional({ type: 'single_choice', config: { options: ['A'] } });
    const multi = optional({ type: 'multi_choice', config: { options: ['A'] } });
    const yesNo = optional({ type: 'yes_no' });
    expect(
      toAnswers([scale, num, text, single, multi, yesNo], {
        [scale.id]: 11,
        [num.id]: '50',
        [text.id]: '   ',
        [single.id]: 'Z',
        [multi.id]: [],
        [yesNo.id]: null,
      }),
    ).toEqual([]);
  });

  it('la opción múltiple va en el orden de las opciones, no en el que se tocaron', () => {
    const multi = optional({ type: 'multi_choice', config: { options: ['A', 'B', 'C'] } });
    expect(toAnswers([multi], { [multi.id]: ['C', 'A'] })).toEqual([
      { questionId: multi.id, value: ['A', 'C'] },
    ]);
  });

  it('el número se envía leído (cuatro decimales) y la opción única tal cual', () => {
    const num = optional({ type: 'number' });
    const single = optional({ type: 'single_choice', config: { options: ['Mucho', 'Poco'] } });
    expect(toAnswers([num, single], { [num.id]: '1,23456', [single.id]: 'Poco' })).toEqual([
      { questionId: num.id, value: 1.2346 },
      { questionId: single.id, value: 'Poco' },
    ]);
  });

  it('un campo que falta o es de otro tipo no responde', () => {
    const scale = optional({ type: 'scale' });
    expect(toAnswers([scale], {})).toEqual([]);
    expect(toAnswers([scale], { [scale.id]: '5' })).toEqual([]);
  });
});
