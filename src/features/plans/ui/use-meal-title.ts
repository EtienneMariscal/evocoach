import { useTranslation } from '@/core/i18n';

import type { MealType } from '../domain/plan-structure';

/** Los nombres de los tipos de comida. Un mapa literal: el comprobador de claves no ve las compuestas. */
export function useMealTypeLabels(): Record<MealType, string> {
  const { t } = useTranslation(['plans']);
  return {
    breakfast: t('plans:mealTypes.breakfast'),
    mid_morning: t('plans:mealTypes.mid_morning'),
    lunch: t('plans:mealTypes.lunch'),
    snack: t('plans:mealTypes.snack'),
    dinner: t('plans:mealTypes.dinner'),
    other: t('plans:mealTypes.other'),
  };
}

/**
 * Cómo se llama una comida, igual para el profesional que la monta y para el cliente en «Hoy»: su nombre y su tipo («Batido ·
 * Merienda»), o solo el tipo si no tiene nombre o el nombre es el propio tipo («Comida», y no «Comida · Comida»).
 */
export function useMealTitle() {
  const { t } = useTranslation(['plans']);
  const labels = useMealTypeLabels();
  return ({ mealType, label }: { mealType: MealType; label: string | null }): string => {
    const type = labels[mealType];
    return label === null || label.trim().toLowerCase() === type.toLowerCase()
      ? type
      : t('plans:builder.meals.withLabel', { label, type });
  };
}
