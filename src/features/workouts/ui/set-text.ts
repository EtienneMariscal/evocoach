import { useTranslation } from '@/core/i18n';
import { formatDecimal } from '@/core/utils/format-number';

import type { SetLog } from '../domain/session';

/** El separador entre series de una misma línea (el mismo punto medio que usan los demás resúmenes de la app). */
const SET_SEPARATOR = ' · ';

/** Lo que se enseña de una serie: la carga y las repeticiones. */
type SetDetail = Pick<SetLog, 'reps' | 'weightKg'>;

/**
 * Cómo se escribe una serie registrada: `40 kg × 8`, o `8 repeticiones` si no llevó carga (peso corporal). Los kilos con coma
 * decimal (`72,5 kg`).
 */
export function useSetText(): (set: SetDetail) => string {
  const { t } = useTranslation(['workouts']);
  return (set) =>
    set.weightKg === null
      ? t('workouts:setText.bodyweight', { count: set.reps })
      : t('workouts:setText.loaded', { weight: formatDecimal(set.weightKg), reps: set.reps });
}

/** Varias series en una sola línea, separadas por un punto medio. */
export function joinSets(texts: readonly string[]): string {
  return texts.join(SET_SEPARATOR);
}
