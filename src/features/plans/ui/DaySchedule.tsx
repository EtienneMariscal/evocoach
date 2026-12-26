import { useTranslation } from '@/core/i18n';
import type { Weekday } from '@/core/utils/local-date';
import { Box, Text } from '@/ui/primitives';

import { daySchedule } from '../domain/plan-weekdays';
import type { PlanDay } from '../domain/plan-structure';
import { useDayTitle } from './use-day-title';

type Props = {
  day: PlanDay;
  /** Todos los días del plan, por orden. */
  days: readonly PlanDay[];
};

/**
 * Qué días de la semana toca un día del plan (ADR 0089), con un aviso si al cliente no le va a salir: porque otros días tienen día de la semana y
 * este no, o porque uno anterior ya se lo lleva (pasa al duplicar un día). Sin días de la semana en todo el plan no enseña nada.
 */
export function DaySchedule({ day, days }: Props) {
  const { t } = useTranslation(['plans']);
  const titleOf = useDayTitle();
  const schedule = daySchedule(days, day.id);
  const name = (weekday: Weekday) => t(`plans:builder.weekdays.names.${weekday}`);
  if (schedule.kind === 'free') {
    return null;
  }
  if (schedule.kind === 'never') {
    return (
      <Text variant="secondary" tone="warning" testID={`day-schedule-${day.id}`}>
        {t('plans:builder.weekdays.never')}
      </Text>
    );
  }
  return (
    <Box gap={1} testID={`day-schedule-${day.id}`}>
      <Text variant="secondary" tone="secondary">
        {t('plans:builder.weekdays.chosen', { days: schedule.weekdays.map(name).join(', ') })}
      </Text>
      {schedule.lost.map(({ weekday, dayId }) => (
        <Text key={weekday} variant="secondary" tone="warning">
          {t('plans:builder.weekdays.lost', { weekday: name(weekday), name: titleOf(days, dayId) })}
        </Text>
      ))}
    </Box>
  );
}
