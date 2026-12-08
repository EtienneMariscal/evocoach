import { useTranslation } from '@/core/i18n';
import { Box, Card, Text } from '@/ui/primitives';

import type { WeekAdherence } from '../domain/week';
import { StatusMark } from './StatusMark';

/** Cómo se pinta cada nivel: signo y tono además del texto, porque el estado no va solo por color. */
const LEVEL_MARKS = {
  high: { glyph: '✓', tone: 'success' },
  medium: { glyph: '–', tone: 'warning' },
  low: { glyph: '✕', tone: 'danger' },
} as const;

/**
 * La adherencia de los últimos siete días hasta ayer (T5.9, ADR 0056): el porcentaje, su nivel con palabras, signo y tono, y de
 * dónde sale (comidas y entrenos hechos de los planificados). Sin nada planificado no hay porcentaje, que no es un 0 %.
 */
export function AdherenceCard({ adherence }: { adherence: WeekAdherence }) {
  const { t } = useTranslation(['week']);
  const { result, level } = adherence;
  const labels = {
    high: t('week:adherence.level.high'),
    medium: t('week:adherence.level.medium'),
    low: t('week:adherence.level.low'),
  };

  return (
    <Card testID="week-adherence">
      <Text variant="heading">{t('week:adherence.title')}</Text>
      <Text tone="secondary">{t('week:adherence.period')}</Text>
      {result.percent === null || level === 'none' ? (
        <Text tone="secondary" testID="week-adherence-nothing">
          {t('week:adherence.nothing')}
        </Text>
      ) : (
        <>
          <Box row align="center" gap={3} wrap>
            <Text variant="numberLarge" numeric testID="week-adherence-percent">
              {t('week:adherence.percent', { percent: result.percent })}
            </Text>
            <Box row align="center" gap={2}>
              <StatusMark
                glyph={LEVEL_MARKS[level].glyph}
                tone={LEVEL_MARKS[level].tone}
                testID="week-adherence-mark"
              />
              <Text
                variant="bodyStrong"
                tone={LEVEL_MARKS[level].tone}
                testID="week-adherence-level"
              >
                {labels[level]}
              </Text>
            </Box>
          </Box>
          {result.meals.planned > 0 ? (
            <Text tone="secondary" testID="week-adherence-meals">
              {t('week:adherence.meals', result.meals)}
            </Text>
          ) : null}
          {result.workouts.planned > 0 ? (
            <Text tone="secondary" testID="week-adherence-workouts">
              {t('week:adherence.workouts', result.workouts)}
            </Text>
          ) : null}
        </>
      )}
    </Card>
  );
}
