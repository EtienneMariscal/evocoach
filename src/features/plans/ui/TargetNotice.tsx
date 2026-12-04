import { useTranslation } from '@/core/i18n';
import { Box, Text } from '@/ui/primitives';

import {
  DEVIATION_TOLERANCE_PERCENT,
  targetDeviations,
  type DeviationDirection,
  type DietTargets,
  type TargetMetric,
} from '../domain/diet-targets';
import type { Macros } from '../domain/nutrition';
import { formatMetricValue, useMetricLabels } from './target-labels';

type Props = {
  /** Lo que suma el día (`dayTotals`). */
  totals: Pick<Macros, TargetMetric>;
  targets: DietTargets;
  testID: string;
};

/** Las marcas de cada estado: el estado nunca va solo por color, y la flecha dice además hacia dónde se aparta. */
const MARKS: Record<DeviationDirection | 'ok', string> = { under: '▼', over: '▲', ok: '✓' };

/** La marca va oculta al lector de pantalla: el texto de al lado ya dice «por debajo», «por encima» o «dentro». */
function Mark({ kind, tone }: { kind: keyof typeof MARKS; tone: 'success' | 'warning' }) {
  return (
    <Box importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      <Text variant="bodyStrong" tone={tone}>
        {MARKS[kind]}
      </Text>
    </Box>
  );
}

/**
 * Cómo está un día frente a los objetivos del plan (T4.10, ADR 0037): una línea por cada métrica con objetivo que se aparta más
 * de ±5 % («Calorías: 150 kcal por debajo del objetivo (1850 de 2000 kcal)»), o «Dentro del objetivo» si ninguna lo hace. Es un
 * AVISO, no un error: el profesional puede dejar el día así. Se anuncia (región viva) porque cambia al añadir o quitar alimentos.
 */
export function TargetNotice({ totals, targets, testID }: Props) {
  const { t } = useTranslation(['plans']);
  const labels = useMetricLabels();
  const deviations = targetDeviations(totals, targets);

  return (
    <Box testID={testID} gap={1} accessibilityLiveRegion="polite">
      {deviations.length === 0 ? (
        <Box row gap={2} testID={`${testID}-ok`}>
          <Mark kind="ok" tone="success" />
          <Box flex={1}>
            <Text tone="success" variant="bodyStrong">
              {t('plans:builder.deviation.ok', { percent: DEVIATION_TOLERANCE_PERCENT })}
            </Text>
          </Box>
        </Box>
      ) : (
        deviations.map((deviation) => {
          const label = labels[deviation.metric];
          const values = {
            metric: label.name,
            unit: label.unit,
            difference: formatMetricValue(deviation.metric, deviation.difference),
            actual: formatMetricValue(deviation.metric, deviation.actual),
            target: formatMetricValue(deviation.metric, deviation.target),
          };
          return (
            <Box row gap={2} key={deviation.metric} testID={`${testID}-${deviation.metric}`}>
              <Mark kind={deviation.direction} tone="warning" />
              <Box flex={1}>
                <Text tone="warning" variant="bodyStrong">
                  {deviation.direction === 'under'
                    ? t('plans:builder.deviation.under', values)
                    : t('plans:builder.deviation.over', values)}
                </Text>
              </Box>
            </Box>
          );
        })
      )}
    </Box>
  );
}
