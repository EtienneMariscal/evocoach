import { useTranslation } from '@/core/i18n';

import type { QuestionType } from '../domain/question';

/** Los textos de los tipos de pregunta y de su obligatoriedad: los comparten el constructor y el formulario. */
export function useQuestionText() {
  const { t } = useTranslation(['checkins']);
  return {
    type: (type: QuestionType) => t(`checkins:question.types.${type}`),
    typeDescription: (type: QuestionType) => t(`checkins:question.typeDescriptions.${type}`),
    requirement: (required: boolean) =>
      required ? t('checkins:builder.row.required') : t('checkins:builder.row.optional'),
  };
}
