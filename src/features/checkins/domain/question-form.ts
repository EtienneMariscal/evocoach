import { z } from 'zod';

import { parseDecimal } from '@/core/utils/parse-decimal';

import {
  QUESTION_TYPES,
  type QuestionConfig,
  type QuestionInput,
  type QuestionType,
} from './question';
import { lengthOf } from './text';

/**
 * Los límites de `checkin_questions` y de `is_valid_question_config` (migración 009): la base de datos sigue siendo la que manda, y
 * esto solo evita ir al servidor con algo que va a rechazar.
 */
export const QUESTION_LABEL_MAX_LENGTH = 200;
export const QUESTION_HELP_MAX_LENGTH = 500;
export const QUESTION_UNIT_MAX_LENGTH = 20;
export const QUESTION_OPTION_MAX_LENGTH = 80;
export const QUESTION_OPTIONS_MIN = 2;
export const QUESTION_OPTIONS_MAX = 20;
export const QUESTION_TEXT_MAX_LENGTH = 2000;
/** Los extremos de una pregunta numérica van acotados a lo que cabe en la respuesta (`numeric(12, 4)`): menos de 100 000 000. */
export const QUESTION_NUMBER_LIMIT = 100_000_000;
/** La `step` de una pregunta numérica solo tiene que no bajar de esto. */
export const QUESTION_STEP_MIN = 0.0001;

/** Lo que hay en los campos del formulario de una pregunta. `type` vacío = todavía sin elegir. Los campos de otro tipo se ignoran. */
export type QuestionFormValues = {
  type: QuestionType | '';
  label: string;
  help: string;
  required: boolean;
  // Numérica
  min: string;
  max: string;
  step: string;
  unit: string;
  // Opción única y múltiple: una opción por línea
  options: string;
  // Texto: máximo de caracteres (vacío = sin tope propio)
  maxLength: string;
};

export const EMPTY_QUESTION_FORM: QuestionFormValues = {
  type: '',
  label: '',
  help: '',
  required: false,
  min: '',
  max: '',
  step: '',
  unit: '',
  options: '',
  maxLength: '',
};

/** Códigos de validación (no textos): la pantalla los traduce con `checkins:question.validation.<código>`. */
export const QUESTION_FORM_ERROR_CODES = [
  'typeRequired',
  'labelRequired',
  'labelTooLong',
  'helpTooLong',
  'minInvalid',
  'maxInvalid',
  'rangeOrder',
  'stepInvalid',
  'unitTooLong',
  'optionsTooFew',
  'optionsTooMany',
  'optionTooLong',
  'optionsDuplicated',
  'maxLengthInvalid',
] as const;
export type QuestionFormErrorCode = (typeof QUESTION_FORM_ERROR_CODES)[number];

export function isQuestionFormErrorCode(value: unknown): value is QuestionFormErrorCode {
  return QUESTION_FORM_ERROR_CODES.some((code) => code === value);
}

/** Un error de validación: el campo del formulario al que se enseña y su código. */
type FieldIssue = {
  readonly field: keyof QuestionFormValues;
  readonly code: QuestionFormErrorCode;
};

/** Las opciones de un texto con una por línea: sin espacios de más y sin líneas vacías. */
export function parseOptions(text: string): readonly string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '');
}

/** Un número para un campo del formulario: con coma (es-ES) y sin separador de miles, que `parseDecimal` leería mal. */
export function numberToText(value: number): string {
  return String(value).replace('.', ',');
}

type Parsed = { readonly config: QuestionConfig; readonly issues: readonly FieldIssue[] };

/** Un extremo del rango (mínimo o máximo): vacío = sin extremo; menos de `QUESTION_NUMBER_LIMIT`. */
function parseBound(text: string, field: 'min' | 'max'): { value?: number; issue?: FieldIssue } {
  if (text.trim() === '') {
    return {};
  }
  const value = parseDecimal(text, 2);
  if (value === null || value >= QUESTION_NUMBER_LIMIT) {
    return { issue: { field, code: field === 'min' ? 'minInvalid' : 'maxInvalid' } };
  }
  return { value };
}

function parseNumberConfig(values: QuestionFormValues): Parsed {
  const issues: FieldIssue[] = [];
  const min = parseBound(values.min, 'min');
  const max = parseBound(values.max, 'max');
  for (const bound of [min, max]) {
    if (bound.issue !== undefined) {
      issues.push(bound.issue);
    }
  }
  if (min.value !== undefined && max.value !== undefined && min.value > max.value) {
    issues.push({ field: 'max', code: 'rangeOrder' });
  }
  let step: number | undefined;
  if (values.step.trim() !== '') {
    const parsed = parseDecimal(values.step, 4);
    if (parsed === null || parsed < QUESTION_STEP_MIN || parsed >= QUESTION_NUMBER_LIMIT) {
      issues.push({ field: 'step', code: 'stepInvalid' });
    } else {
      step = parsed;
    }
  }
  const unit = values.unit.trim();
  if (lengthOf(unit) > QUESTION_UNIT_MAX_LENGTH) {
    issues.push({ field: 'unit', code: 'unitTooLong' });
  }
  return {
    issues,
    config: {
      ...(min.value === undefined ? {} : { min: min.value }),
      ...(max.value === undefined ? {} : { max: max.value }),
      ...(step === undefined ? {} : { step }),
      ...(unit === '' ? {} : { unit }),
    },
  };
}

function parseChoiceConfig(values: QuestionFormValues): Parsed {
  const options = parseOptions(values.options);
  const issues: FieldIssue[] = [];
  if (options.length < QUESTION_OPTIONS_MIN) {
    issues.push({ field: 'options', code: 'optionsTooFew' });
  } else if (options.length > QUESTION_OPTIONS_MAX) {
    issues.push({ field: 'options', code: 'optionsTooMany' });
  } else if (options.some((option) => lengthOf(option) > QUESTION_OPTION_MAX_LENGTH)) {
    issues.push({ field: 'options', code: 'optionTooLong' });
  } else if (new Set(options).size !== options.length) {
    issues.push({ field: 'options', code: 'optionsDuplicated' });
  }
  return { issues, config: { options } };
}

function parseTextConfig(values: QuestionFormValues): Parsed {
  const text = values.maxLength.trim();
  if (text === '') {
    return { issues: [], config: {} };
  }
  const maxLength = /^\d{1,4}$/.test(text) ? Number(text) : 0;
  if (maxLength < 1 || maxLength > QUESTION_TEXT_MAX_LENGTH) {
    return { issues: [{ field: 'maxLength', code: 'maxLengthInvalid' }], config: {} };
  }
  return { issues: [], config: { max_length: maxLength } };
}

function parseConfig(type: QuestionType, values: QuestionFormValues): Parsed {
  switch (type) {
    case 'number':
      return parseNumberConfig(values);
    case 'single_choice':
    case 'multi_choice':
      return parseChoiceConfig(values);
    case 'text':
      return parseTextConfig(values);
    case 'scale':
    case 'yes_no':
      return { issues: [], config: {} };
  }
}

/** Valida el formulario entero: los errores por campo y, si no hay ninguno, lo que se guarda. */
function parseQuestion(values: QuestionFormValues): {
  readonly issues: readonly FieldIssue[];
  readonly input: QuestionInput | null;
} {
  const issues: FieldIssue[] = [];
  const label = values.label.trim();
  if (label === '') {
    issues.push({ field: 'label', code: 'labelRequired' });
  } else if (lengthOf(label) > QUESTION_LABEL_MAX_LENGTH) {
    issues.push({ field: 'label', code: 'labelTooLong' });
  }
  const help = values.help.trim();
  if (lengthOf(help) > QUESTION_HELP_MAX_LENGTH) {
    issues.push({ field: 'help', code: 'helpTooLong' });
  }
  if (values.type === '') {
    issues.push({ field: 'type', code: 'typeRequired' });
    return { issues, input: null };
  }
  const parsed = parseConfig(values.type, values);
  issues.push(...parsed.issues);
  if (issues.length > 0) {
    return { issues, input: null };
  }
  return {
    issues,
    input: {
      type: values.type,
      label,
      help: help === '' ? null : help,
      required: values.required,
      config: parsed.config,
    },
  };
}

export const questionFormSchema = z
  .object({
    type: z.enum(['', ...QUESTION_TYPES]),
    label: z.string(),
    help: z.string(),
    required: z.boolean(),
    min: z.string(),
    max: z.string(),
    step: z.string(),
    unit: z.string(),
    options: z.string(),
    maxLength: z.string(),
  })
  .superRefine((values, context) => {
    for (const issue of parseQuestion(values).issues) {
      context.addIssue({ code: 'custom', message: issue.code, path: [issue.field] });
    }
  });

/** Los valores del formulario como los guarda la base de datos, o `null` si no pasan la validación. */
export function toQuestionInput(values: QuestionFormValues): QuestionInput | null {
  return parseQuestion(values).input;
}

/** Lo contrario: los campos de una pregunta que se va a editar. */
export function questionToFormValues(question: QuestionInput): QuestionFormValues {
  const { config } = question;
  return {
    type: question.type,
    label: question.label,
    help: question.help ?? '',
    required: question.required,
    min: config.min === undefined ? '' : numberToText(config.min),
    max: config.max === undefined ? '' : numberToText(config.max),
    step: config.step === undefined ? '' : numberToText(config.step),
    unit: config.unit ?? '',
    options: (config.options ?? []).join('\n'),
    maxLength: config.max_length === undefined ? '' : String(config.max_length),
  };
}
