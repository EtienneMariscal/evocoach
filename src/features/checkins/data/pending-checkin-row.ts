import { z } from 'zod';

import type { ClientSnapshot } from '@contracts/sync';

import { AppError } from '@/core/errors';

import { sortQuestions } from '../domain/question';
import type { PendingCheckin } from '../domain/pending-checkin';
import { questionRow, toQuestion } from './question-row';

/** Las columnas de un check-in que lee el cliente. */
export const CHECKIN_COLUMNS = 'id, due_on, template_id';

export const checkinRow = z.object({
  id: z.string(),
  due_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  template_id: z.string(),
});

/**
 * El check-in pendiente con sus preguntas a partir de lo que devuelven las tablas. Lanza `unknown` si algo no tiene la forma
 * esperada (nunca se enseña el contenido): quien lee del snapshot lo atrapa y se salta el sembrado.
 */
export function toPendingCheckin(checkin: unknown, questions: unknown): PendingCheckin {
  const row = checkinRow.safeParse(checkin);
  const rows = z.array(questionRow).safeParse(questions);
  if (!row.success || !rows.success) {
    throw new AppError('unknown');
  }
  return {
    id: row.data.id,
    dueOn: row.data.due_on,
    templateId: row.data.template_id,
    questions: sortQuestions(rows.data.map(toQuestion)),
  };
}

/**
 * El check-in pendiente que trae `get_client_snapshot` (ya con las preguntas vigentes y solo si el vínculo sigue activo), o `null`
 * si no hay ninguno. Las preguntas del snapshot no llevan su plantilla: es la del check-in.
 */
export function pendingCheckinFromSnapshot(
  checkin: ClientSnapshot['checkin'],
): PendingCheckin | null {
  if (checkin === null) {
    return null;
  }
  return toPendingCheckin(
    { id: checkin.id, due_on: checkin.due_on, template_id: checkin.template_id },
    checkin.questions.map((question) => ({ ...question, template_id: checkin.template_id })),
  );
}
