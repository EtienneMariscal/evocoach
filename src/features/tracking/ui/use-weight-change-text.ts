import { useTranslation } from '@/core/i18n';
import { formatDecimal } from '@/core/utils/format-number';

import type { WeightSummary } from '../domain/weight';
import { formatDay } from './format-day';

/** Lo que cambió el último peso respecto al anterior, en una frase sin juicio (R11), o `null` si solo hay uno. */
export function useWeightChangeText(): (summary: WeightSummary) => string | null {
  const { t } = useTranslation(['tracking']);
  return ({ previous, changeKg }) => {
    if (previous === null || changeKg === null) {
      return null;
    }
    const date = formatDay(previous.localDate);
    if (changeKg === 0) {
      return t('tracking:weight.change.same', { date });
    }
    const value = formatDecimal(Math.abs(changeKg), 2);
    return changeKg > 0
      ? t('tracking:weight.change.up', { value, date })
      : t('tracking:weight.change.down', { value, date });
  };
}

/** Lo mismo, dicho a su profesional: «Ha bajado…», no «Has bajado…». */
export function useClientWeightChangeText(): (summary: WeightSummary) => string | null {
  const { t } = useTranslation(['tracking']);
  return ({ previous, changeKg }) => {
    if (previous === null || changeKg === null) {
      return null;
    }
    const date = formatDay(previous.localDate);
    if (changeKg === 0) {
      return t('tracking:clientView.weight.change.same', { date });
    }
    const value = formatDecimal(Math.abs(changeKg), 2);
    return changeKg > 0
      ? t('tracking:clientView.weight.change.up', { value, date })
      : t('tracking:clientView.weight.change.down', { value, date });
  };
}
