import { useTranslation } from '@/core/i18n';
import { formatDecimal } from '@/core/utils/format-number';

import {
  MEASUREMENT_DECIMALS,
  MEASUREMENT_UNITS,
  type MeasurementType,
} from '../domain/measurements';

/**
 * Los textos de las medidas (T5.7): el nombre de cada tipo y cómo se escribe un valor en su unidad. Cada clave se escribe entera
 * (nada de `t(\`…${type}\`)`): así el comprobador de textos las ve y el tipado las cubre.
 */
export function useMeasurementText() {
  const { t } = useTranslation(['tracking']);
  const names: Readonly<Record<MeasurementType, string>> = {
    waist: t('tracking:measurements.types.waist'),
    hip: t('tracking:measurements.types.hip'),
    chest: t('tracking:measurements.types.chest'),
    arm: t('tracking:measurements.types.arm'),
    thigh: t('tracking:measurements.types.thigh'),
    body_fat_pct: t('tracking:measurements.types.body_fat_pct'),
  };

  /** La unidad de un tipo, sola («cm», «%»). */
  const unit = (type: MeasurementType): string =>
    MEASUREMENT_UNITS[type] === 'cm'
      ? t('tracking:measurements.units.cm')
      : t('tracking:measurements.units.percent');

  /** Un valor con su unidad: «81,5 cm», «18 %». */
  const value = (type: MeasurementType, amount: number): string => {
    const text = formatDecimal(amount, MEASUREMENT_DECIMALS);
    return MEASUREMENT_UNITS[type] === 'cm'
      ? t('tracking:measurements.valueCm', { value: text })
      : t('tracking:measurements.valuePercent', { value: text });
  };

  /** Cuánto ha cambiado algo (siempre positivo): «1,5 cm»; la grasa cambia en puntos («0,5 puntos»), no en «%» de un %. */
  const delta = (type: MeasurementType, amount: number): string =>
    MEASUREMENT_UNITS[type] === 'cm'
      ? value(type, amount)
      : t('tracking:measurements.valuePoints', {
          value: formatDecimal(amount, MEASUREMENT_DECIMALS),
        });

  return { names, unit, value, delta };
}
