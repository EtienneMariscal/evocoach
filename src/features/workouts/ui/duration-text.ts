import { useTranslation } from '@/core/i18n';

import { durationParts } from '../domain/finish';

/**
 * Cómo se escribe cuánto duró un entreno: `45 minutos`, `1 h 30 min` o `Menos de 1 minuto` (los segundos de más se descartan).
 * Lo comparten el resumen del entreno (T5.5) y las filas del historial (T5.8).
 */
export function useDurationText(): (totalSeconds: number) => string {
  const { t } = useTranslation(['workouts']);
  return (totalSeconds) => {
    const { hours, minutes } = durationParts(totalSeconds);
    if (hours > 0) {
      return t('workouts:summary.durationHoursMinutes', { hours, minutes });
    }
    return minutes === 0
      ? t('workouts:summary.durationLessThanMinute')
      : t('workouts:summary.durationMinutes', { count: minutes });
  };
}
