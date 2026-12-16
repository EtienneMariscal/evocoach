import type { FieldError, Resolver, ResolverError, ResolverSuccess } from 'react-hook-form';

import { checkinFormSchema, type AnswerFields } from '../domain/answers';
import type { CheckinQuestion } from '../domain/question';

/** Los valores del formulario de un check-in: lo escrito en cada pregunta, por su id. */
export type CheckinFormValues = { answers: AnswerFields };

/**
 * El resolver de `react-hook-form` del check-in: valida con `checkinFormSchema` (Zod) y deja el error de cada pregunta, con el
 * código de `answerError` como mensaje, en `answers.<id>`. Va escrito a mano y no con `zodResolver` porque el esquema se construye
 * con las preguntas y sus tipos no encajan con los del formulario; así devuelve lo mismo que recibe.
 */
export function checkinResolver(
  questions: readonly CheckinQuestion[],
): Resolver<CheckinFormValues> {
  const schema = checkinFormSchema(questions);
  return (values) => {
    const result = schema.safeParse(values);
    if (result.success) {
      const success: ResolverSuccess<CheckinFormValues> = { values, errors: {} };
      return success;
    }
    const answers: Record<string, FieldError> = {};
    for (const issue of result.error.issues) {
      const id = issue.path[1];
      if (typeof id === 'string' && answers[id] === undefined) {
        answers[id] = { type: 'validate', message: issue.message };
      }
    }
    const failure: ResolverError<CheckinFormValues> = { values: {}, errors: { answers } };
    return failure;
  };
}
