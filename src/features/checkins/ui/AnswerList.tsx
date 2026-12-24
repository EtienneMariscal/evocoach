import { useTranslation } from '@/core/i18n';
import { formatDecimal } from '@/core/utils/format-number';
import { Box, Card, Text } from '@/ui/primitives';
import type { Density } from '@/ui/theme';

import type { ReceivedAnswer, ReceivedAnswerValue } from '../domain/records';

type Props = {
  answers: readonly ReceivedAnswer[];
  density: Density;
};

/** Las cifras de una respuesta numérica se guardan con cuatro decimales como mucho (`numeric(12, 4)`). */
const NUMBER_DECIMALS = 4;

/**
 * Las respuestas de un check-in, en el orden del cuestionario: la pregunta tal como se contestó y, debajo, la respuesta. Lo lee el
 * profesional al revisar (T7.10, ADR 0067) y el cliente en su historial. Cada respuesta es UN elemento para el lector de pantalla
 * (la pregunta y su respuesta se leen juntas). Las preguntas que el cliente dejó sin contestar no están: el servidor no las guarda.
 */
export function AnswerList({ answers, density }: Props) {
  const { t } = useTranslation(['checkins']);

  const text = (answer: ReceivedAnswerValue): string => {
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

  return (
    <Card density={density} testID="checkin-answers">
      <Text variant="heading" accessibilityRole="header">
        {t('checkins:records.answers.title')}
      </Text>
      {answers.length === 0 ? (
        <Text tone="secondary" testID="checkin-answers-empty">
          {t('checkins:records.answers.empty')}
        </Text>
      ) : (
        answers.map((item) => (
          <Box
            key={item.questionId}
            gap={1}
            accessible
            testID={`checkin-answer-${item.questionId}`}
          >
            <Text tone="secondary">{item.label}</Text>
            <Text variant="bodyStrong">{text(item.answer)}</Text>
          </Box>
        ))
      )}
    </Card>
  );
}
