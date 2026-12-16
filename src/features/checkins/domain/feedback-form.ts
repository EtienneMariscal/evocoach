import { z } from 'zod';

import { isVisibleText, lengthOf } from './text';

/** El mismo límite que `checkins_feedback_valid` (migración 009): la base de datos sigue siendo la que manda. */
export const FEEDBACK_MAX_LENGTH = 2000;

/** Lo que hay en el campo del comentario al revisar un check-in. */
export type FeedbackFormValues = {
  feedback: string;
};

export const EMPTY_FEEDBACK_FORM: FeedbackFormValues = { feedback: '' };

/** Códigos de validación (no textos): la pantalla los traduce con `checkins:review.feedback.errors.<código>`. */
export const FEEDBACK_ERROR_CODES = ['tooLong', 'invisible'] as const;
export type FeedbackErrorCode = (typeof FEEDBACK_ERROR_CODES)[number];

export function isFeedbackErrorCode(value: unknown): value is FeedbackErrorCode {
  return FEEDBACK_ERROR_CODES.some((code) => code === value);
}

/**
 * El comentario es OPCIONAL: vacío o en blanco = revisar sin comentario. Si hay, se guarda sin los espacios de los extremos, de 1 a
 * 2000 caracteres y con algo visible (lo mismo que la RPC `review_checkin`, migración 027).
 */
export const feedbackFormSchema = z.object({
  feedback: z
    .string()
    .trim()
    .refine((value) => lengthOf(value) <= FEEDBACK_MAX_LENGTH, 'tooLong')
    .refine((value) => value === '' || isVisibleText(value), 'invisible'),
});

/** El comentario listo para enviar: sin espacios de más, o `null` si no hay (se revisa sin comentario). */
export function toFeedback(values: FeedbackFormValues): string | null {
  const feedback = values.feedback.trim();
  return feedback === '' ? null : feedback;
}
