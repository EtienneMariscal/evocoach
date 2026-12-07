import { useTranslation } from '@/core/i18n';

import type { WorkoutDay } from '../domain/routine';

/** El nombre de un día de la rutina: el que le puso el profesional o «Día N» (por su lugar en la rutina, desde 1). */
export function useDayTitle(): (day: WorkoutDay, number: number) => string {
  const { t } = useTranslation(['plans']);
  return (day, number) => day.name ?? t('plans:builder.days.defaultName', { number });
}
