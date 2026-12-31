import { useTranslation } from '@/core/i18n';
import { Box, Card, Text } from '@/ui/primitives';
import type { Density } from '@/ui/theme';

import type { ReceivedAnswer } from '../domain/records';
import { useAnswerText } from './use-answer-text';

type Props = {
  answers: readonly ReceivedAnswer[];
  density: Density;
};

/**
 * Las respuestas de un check-in, en el orden del cuestionario: la pregunta tal como se contestó y, debajo, la respuesta. Lo lee el
 * profesional al revisar (T7.10, ADR 0067) y el cliente en su historial. Cada respuesta es UN elemento para el lector de pantalla
 * (la pregunta y su respuesta se leen juntas). Las preguntas que el cliente dejó sin contestar no están: el servidor no las guarda.
 */
export function AnswerList({ answers, density }: Props) {
  const { t } = useTranslation(['checkins']);

  const text = useAnswerText();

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
