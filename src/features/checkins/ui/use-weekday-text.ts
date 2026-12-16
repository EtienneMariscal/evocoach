import { useTranslation } from '@/core/i18n';

import type { CheckinWeekday } from '../domain/assignment';

/** Los textos de los días de la semana del check-in: «Lunes» para elegirlo y «Cada lunes» para decir cuándo llega. */
export function useWeekdayText() {
  const { t } = useTranslation(['checkins']);
  return {
    name: (day: CheckinWeekday) => t(`checkins:assignment.weekdays.${day}`),
    every: (day: CheckinWeekday) => t(`checkins:assignment.every.${day}`),
  };
}
