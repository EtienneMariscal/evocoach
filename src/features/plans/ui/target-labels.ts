import { useTranslation } from '@/core/i18n';
import { formatDecimal } from '@/core/utils/format-number';

import type { TargetMetric } from '../domain/diet-targets';

/** Cuántos decimales se enseñan de cada métrica: las kcal enteras y los gramos con uno (como `MacroLine`). */
const DISPLAY_DECIMALS: Record<TargetMetric, number> = {
  kcal: 0,
  proteinG: 1,
  carbsG: 1,
  fatG: 1,
};

/** Un valor de una métrica con su formato de es-ES (coma decimal), sin la unidad. */
export function formatMetricValue(metric: TargetMetric, value: number): string {
  return formatDecimal(value, DISPLAY_DECIMALS[metric]);
}

export type MetricLabel = { readonly name: string; readonly unit: string };

/**
 * El nombre y la unidad de cada métrica de los objetivos («Calorías», «kcal»; «Proteínas», «g»…). Un mapa literal: el comprobador
 * de claves de i18n no ve las compuestas.
 */
export function useMetricLabels(): Record<TargetMetric, MetricLabel> {
  const { t } = useTranslation(['plans']);
  const grams = t('plans:builder.targets.units.grams');
  return {
    kcal: {
      name: t('plans:builder.targets.metrics.kcal'),
      unit: t('plans:builder.targets.units.kcal'),
    },
    proteinG: { name: t('plans:builder.targets.metrics.proteinG'), unit: grams },
    carbsG: { name: t('plans:builder.targets.metrics.carbsG'), unit: grams },
    fatG: { name: t('plans:builder.targets.metrics.fatG'), unit: grams },
  };
}
