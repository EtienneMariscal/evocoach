import { z } from 'zod';

import { AppError } from '@/core/errors';

import { QUESTION_TYPES } from '../domain/question';
import {
  RECORD_STATUSES,
  type CheckinRecord,
  type InboxItem,
  type ReceivedAnswer,
  type ReceivedAnswerValue,
} from '../domain/records';

/** Las columnas de un check-in enviado en una lista (sin respuestas). */
export const RECORD_COLUMNS =
  'id, client_id, due_on, status, submitted_at, reviewed_at, professional_feedback';

/**
 * El nombre del cliente se trae con la clave foránea compuesta del check-in (`checkins_client_fkey`): la política de lectura de
 * `profiles` deja ver solo a los clientes con vínculo activo, y la de `checkins`, solo los de ese vínculo.
 */
export const CLIENT_NAME_COLUMNS = 'profiles!checkins_client_fkey(full_name)';

/** El check-in con el nombre del cliente. */
export const INBOX_COLUMNS = `${RECORD_COLUMNS}, ${CLIENT_NAME_COLUMNS}`;

/** El check-in con el nombre, el cuestionario y todas sus respuestas (cada una lleva copia del texto y del tipo de su pregunta). */
export const DETAIL_COLUMNS = `${INBOX_COLUMNS}, template_id, checkin_answers(question_id, question_label, question_type, value_number, value_text, value_json)`;

export const recordRow = z.object({
  id: z.string(),
  client_id: z.string(),
  due_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  // Las lecturas piden solo estos dos estados: un pendiente que llegara aquí no tiene la forma esperada.
  status: z.enum(RECORD_STATUSES),
  submitted_at: z.string(),
  reviewed_at: z.string().nullable(),
  professional_feedback: z.string().nullable(),
});

const profileRow = z.object({ full_name: z.string().nullable() }).nullable();

export const inboxRow = recordRow.extend({ profiles: profileRow });

const answerRow = z.object({
  question_id: z.string(),
  question_label: z.string(),
  question_type: z.enum(QUESTION_TYPES),
  value_number: z.number().nullable(),
  value_text: z.string().nullable(),
  value_json: z.unknown(),
});

export const detailRow = inboxRow.extend({
  template_id: z.string(),
  checkin_answers: z.array(answerRow),
});

/** De cada pregunta del cuestionario, lo que la respuesta no lleva copiado: su lugar y su unidad. */
export const questionInfoRow = z.object({
  id: z.string(),
  position: z.number(),
  config: z.object({ unit: z.string().optional() }),
});

export const toRecord = (row: z.infer<typeof recordRow>): CheckinRecord => ({
  id: row.id,
  clientId: row.client_id,
  dueOn: row.due_on,
  status: row.status,
  submittedAt: row.submitted_at,
  reviewedAt: row.reviewed_at,
  feedback: row.professional_feedback,
});

export const toInboxItem = (row: z.infer<typeof inboxRow>): InboxItem => ({
  ...toRecord(row),
  clientName: row.profiles?.full_name ?? null,
});

const isStringList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === 'string');

/**
 * El valor de una respuesta según el tipo de su pregunta (`checkin_answers_value_type`, migración 009): escala y número en
 * `value_number`, sí/no y opción múltiple en `value_json`, opción única y texto en `value_text`. Lanza `unknown` si no tiene la
 * forma de su tipo (nunca se enseña el contenido).
 */
function toAnswerValue(row: z.infer<typeof answerRow>): ReceivedAnswerValue {
  switch (row.question_type) {
    case 'scale':
    case 'number':
      if (typeof row.value_number === 'number') {
        return { type: row.question_type, value: row.value_number };
      }
      break;
    case 'yes_no':
      if (typeof row.value_json === 'boolean') {
        return { type: 'yes_no', value: row.value_json };
      }
      break;
    case 'single_choice':
    case 'text':
      if (typeof row.value_text === 'string') {
        return { type: row.question_type, value: row.value_text };
      }
      break;
    case 'multi_choice':
      if (isStringList(row.value_json)) {
        return { type: 'multi_choice', value: row.value_json };
      }
      break;
  }
  throw new AppError('unknown');
}

export function toReceivedAnswer(
  row: z.infer<typeof answerRow>,
  unit?: string | undefined,
): ReceivedAnswer {
  const answer = toAnswerValue(row);
  return {
    questionId: row.question_id,
    label: row.question_label,
    answer: answer.type === 'number' && unit !== undefined ? { ...answer, unit } : answer,
  };
}
