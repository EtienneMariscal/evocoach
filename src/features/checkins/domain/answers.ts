import { z } from 'zod';

import { parseDecimal } from '@/core/utils/parse-decimal';

import type { CheckinQuestion, QuestionType } from './question';
import { QUESTION_NUMBER_LIMIT, QUESTION_TEXT_MAX_LENGTH } from './question-form';
import { isVisibleText, lengthOf } from './text';

/** La escala es siempre de 1 a 10 (`checkin_answers_value_type`, migración 009). */
export const SCALE_MIN = 1;
export const SCALE_MAX = 10;
/** Los valores de la escala, de menor a mayor. */
export const SCALE_VALUES: readonly number[] = Array.from(
  { length: SCALE_MAX - SCALE_MIN + 1 },
  (_, index) => SCALE_MIN + index,
);
/** Una respuesta numérica se guarda como `numeric(12, 4)`: cuatro decimales y menos de 100 000 000. */
export const NUMBER_ANSWER_DECIMALS = 4;
/** El tope de una respuesta de texto cuando la pregunta no pone el suyo (`prepare_checkin_answer`). */
export const TEXT_ANSWER_MAX_LENGTH = QUESTION_TEXT_MAX_LENGTH;

/**
 * Lo que hay en el campo de una pregunta mientras se responde, según su tipo:
 *   scale `number | null` · number `string` (lo escrito, con coma o punto) · yes_no `boolean | null` · single_choice `string | null`
 *   · multi_choice `string[]` · text `string`.
 * Es lo que guarda el borrador, así que debe sobrevivir a `JSON.stringify`.
 */
export type AnswerField = string | number | boolean | string[] | null;

/** Los campos del formulario, por id de pregunta. */
export type AnswerFields = Record<string, AnswerField>;

/** El valor de una respuesta tal como se envía: un número, un booleano, un texto o una lista de textos. */
export type AnswerValue = number | boolean | string | string[];

/** Una respuesta lista para enviar. Las preguntas sin responder no tienen. */
export type Answer = { readonly questionId: string; readonly value: AnswerValue };

/** Códigos de validación (no textos): la pantalla los traduce con `checkins:client.form.errors.<código>`. */
export const ANSWER_ERROR_CODES = [
  'required',
  'scaleInvalid',
  'numberInvalid',
  'numberTooLow',
  'numberTooHigh',
  'choiceInvalid',
  'textTooLong',
] as const;
export type AnswerErrorCode = (typeof ANSWER_ERROR_CODES)[number];

export function isAnswerErrorCode(value: unknown): value is AnswerErrorCode {
  return ANSWER_ERROR_CODES.some((code) => code === value);
}

/** Cómo se lee lo que hay en un campo: sin responder, con algo que no vale (y por qué) o con una respuesta. */
type Reading =
  | { readonly kind: 'empty' }
  | { readonly kind: 'invalid'; readonly code: AnswerErrorCode }
  | { readonly kind: 'ok'; readonly value: AnswerValue };

const EMPTY: Reading = { kind: 'empty' };
const invalid = (code: AnswerErrorCode): Reading => ({ kind: 'invalid', code });
const ok = (value: AnswerValue): Reading => ({ kind: 'ok', value });

const isStringList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === 'string');

/** El campo vacío de un tipo de pregunta. */
export function emptyField(type: QuestionType): AnswerField {
  switch (type) {
    case 'scale':
    case 'yes_no':
    case 'single_choice':
      return null;
    case 'number':
    case 'text':
      return '';
    case 'multi_choice':
      return [];
  }
}

/** Todos los campos vacíos de una lista de preguntas. */
export function emptyFields(questions: readonly CheckinQuestion[]): AnswerFields {
  return Object.fromEntries(questions.map((question) => [question.id, emptyField(question.type)]));
}

/** ¿Tiene `value` la forma que guarda el campo de este tipo? */
function hasShape(type: QuestionType, value: unknown): value is AnswerField {
  switch (type) {
    case 'scale':
      return value === null || typeof value === 'number';
    case 'yes_no':
      return value === null || typeof value === 'boolean';
    case 'single_choice':
      return value === null || typeof value === 'string';
    case 'number':
    case 'text':
      return typeof value === 'string';
    case 'multi_choice':
      return isStringList(value);
  }
}

/**
 * Los campos del formulario a partir de un borrador guardado (`raw`, que puede ser cualquier cosa: viene del disco): lo que tiene la
 * forma de su pregunta se conserva, lo demás (una pregunta que ya no está, un valor de otro tipo) se queda vacío.
 */
export function fieldsFromDraft(questions: readonly CheckinQuestion[], raw: unknown): AnswerFields {
  const saved = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  return Object.fromEntries(
    questions.map((question) => {
      const value = saved[question.id];
      return [question.id, hasShape(question.type, value) ? value : emptyField(question.type)];
    }),
  );
}

function readNumber(question: CheckinQuestion, field: AnswerField): Reading {
  if (typeof field !== 'string' || field.trim() === '') {
    return EMPTY;
  }
  const value = parseDecimal(field, NUMBER_ANSWER_DECIMALS);
  if (value === null || value >= QUESTION_NUMBER_LIMIT) {
    return invalid('numberInvalid');
  }
  const { min, max } = question.config;
  if (min !== undefined && value < min) {
    return invalid('numberTooLow');
  }
  if (max !== undefined && value > max) {
    return invalid('numberTooHigh');
  }
  return ok(value);
}

function readText(question: CheckinQuestion, field: AnswerField): Reading {
  if (typeof field !== 'string' || !isVisibleText(field)) {
    return EMPTY;
  }
  const text = field.trim();
  return lengthOf(text) > (question.config.max_length ?? TEXT_ANSWER_MAX_LENGTH)
    ? invalid('textTooLong')
    : ok(text);
}

function readMulti(question: CheckinQuestion, field: AnswerField): Reading {
  if (!isStringList(field) || field.length === 0) {
    return EMPTY;
  }
  const options = question.config.options ?? [];
  const known = field.every((item) => options.includes(item));
  if (!known || new Set(field).size !== field.length) {
    return invalid('choiceInvalid');
  }
  // En el orden de las opciones, no en el que se tocaron: así dos personas que eligen lo mismo mandan lo mismo.
  return ok(options.filter((option) => field.includes(option)));
}

/** Lee lo que hay en el campo de una pregunta. `field` puede ser `undefined` (un campo que el formulario aún no registró). */
function readAnswer(question: CheckinQuestion, field: unknown): Reading {
  const value = hasShape(question.type, field) ? field : emptyField(question.type);
  switch (question.type) {
    case 'scale':
      if (value === null) {
        return EMPTY;
      }
      return typeof value === 'number' &&
        Number.isInteger(value) &&
        value >= SCALE_MIN &&
        value <= SCALE_MAX
        ? ok(value)
        : invalid('scaleInvalid');
    case 'number':
      return readNumber(question, value);
    case 'yes_no':
      return typeof value === 'boolean' ? ok(value) : EMPTY;
    case 'single_choice':
      if (typeof value !== 'string' || value === '') {
        return EMPTY;
      }
      return (question.config.options ?? []).includes(value) ? ok(value) : invalid('choiceInvalid');
    case 'multi_choice':
      return readMulti(question, value);
    case 'text':
      return readText(question, value);
  }
}

/**
 * El error de un campo, o `null` si está bien: una respuesta que no vale, o una pregunta obligatoria sin responder. Una opcional
 * sin responder no es un error: simplemente no se envía.
 */
export function answerError(question: CheckinQuestion, field: unknown): AnswerErrorCode | null {
  const reading = readAnswer(question, field);
  if (reading.kind === 'invalid') {
    return reading.code;
  }
  return reading.kind === 'empty' && question.required ? 'required' : null;
}

/**
 * El esquema del formulario de un check-in: un campo por pregunta, cuyo error es el código de `answerError`. Se construye con las
 * preguntas porque cada check-in trae las suyas. Antes de validar se completan los campos que faltan (una pregunta que aún no se
 * registró cuenta como sin responder) y se descartan los que no son de ninguna pregunta.
 */
export function checkinFormSchema(questions: readonly CheckinQuestion[]) {
  const fields = z.object(
    Object.fromEntries(
      questions.map((question) => [
        question.id,
        z.unknown().superRefine((field, ctx) => {
          const code = answerError(question, field);
          if (code !== null) {
            ctx.addIssue({ code: 'custom', message: code });
          }
        }),
      ]),
    ),
  );
  return z.object({ answers: z.preprocess((raw) => fieldsFromDraft(questions, raw), fields) });
}

/**
 * Las respuestas que se envían: solo las de las preguntas que se contestaron, en el orden de las preguntas, con el valor ya
 * normalizado (números leídos, textos sin los espacios de los extremos, opciones múltiples en el orden de las opciones). Lo que no
 * vale o está sin responder se deja fuera: quien llama ya validó el formulario con `checkinFormSchema`.
 */
export function toAnswers(
  questions: readonly CheckinQuestion[],
  fields: Readonly<Record<string, unknown>>,
): readonly Answer[] {
  const answers: Answer[] = [];
  for (const question of questions) {
    const reading = readAnswer(question, fields[question.id]);
    if (reading.kind === 'ok') {
      answers.push({ questionId: question.id, value: reading.value });
    }
  }
  return answers;
}
