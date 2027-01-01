import { useTranslation } from '@/core/i18n';
import { formatDecimal } from '@/core/utils/format-number';

import type { ReceivedAnswerValue } from '../domain/records';

/** Las cifras de una respuesta numérica se guardan con cuatro decimales como mucho (`numeric(12, 4)`). */
const NUMBER_DECIMALS = 4;

/** Una respuesta de un check-in, dicha como se lee: «7 de 10», «8.000 pasos», «Sí». */
export function useAnswerText(): (answer: ReceivedAnswerValue) => string {
  const { t } = useTranslation(['checkins']);
  return (answer) => {
    switch (answer.type) {
      case 'scale':
        return t('checkins:records.answers.scale', { value: answer.value });
      case 'number': {
        const value = formatDecimal(answer.value, NUMBER_DECIMALS);
        return answer.unit === undefined
          ? value
          : t('checkins:records.answers.withUnit', { value, unit: answer.unit });
      }
      case 'yes_no':
        return answer.value ? t('checkins:records.answers.yes') : t('checkins:records.answers.no');
      case 'multi_choice':
        return answer.value.join(', ');
      case 'single_choice':
      case 'text':
        return answer.value;
    }
  };
}
