import { useTranslation } from '@/core/i18n';
import { formatLocalWeekday } from '@/core/utils/format-date';
import { Box, Card, Column, Text } from '@/ui/primitives';

import type { WeekDayMeals, WeekDayView } from '../domain/week';
import { StatusMark } from './StatusMark';

const DONE_MARK = '✓';

type Props = {
  day: WeekDayView;
  /** Si el cliente tiene dieta (con ella, un día sin comidas lo dice; sin ella no hay línea de comidas). */
  hasDiet: boolean;
};

/** La línea de comidas de un día: qué día de la dieta toca y cuántas lleva hechas (o cuántas son, si el día no ha llegado). */
function MealsLine({
  meals,
  when,
  date,
}: {
  meals: WeekDayMeals;
  when: WeekDayView['when'];
  date: string;
}) {
  const { t } = useTranslation(['week', 'plans']);
  if (meals.kind === 'none') {
    return (
      <Text tone="secondary" testID={`week-day-${date}-meals`}>
        {t('week:day.noMeals')}
      </Text>
    );
  }
  const name = meals.name ?? t('plans:builder.days.defaultName', { number: meals.number });
  if (meals.planned === 0) {
    return (
      <Text tone="secondary" testID={`week-day-${date}-meals`}>
        {t('week:day.mealsEmpty', { name })}
      </Text>
    );
  }
  const complete = meals.done === meals.planned;
  const text =
    // Un día que no ha llegado solo dice cuántas comidas tocarán.
    when === 'future'
      ? t('week:day.mealsPlanned', { name, count: meals.planned })
      : t('week:day.mealsProgress', { name, done: meals.done, count: meals.planned });
  return (
    <Box row gap={2}>
      {complete ? (
        <StatusMark glyph={DONE_MARK} tone="success" testID={`week-day-${date}-meals-mark`} />
      ) : null}
      <Box flex={1}>
        <Text tone={complete ? 'success' : 'secondary'} testID={`week-day-${date}-meals`}>
          {text}
        </Text>
      </Box>
    </Box>
  );
}

/** La línea del entreno de un día, o nada si ni tocaba ni se entrenó. */
function WorkoutLine({ day }: { day: WeekDayView }) {
  const { t } = useTranslation(['week']);
  const { planned, done } = day.workout;
  if (done) {
    return (
      <Box row gap={2}>
        <StatusMark glyph={DONE_MARK} tone="success" testID={`week-day-${day.date}-workout-mark`} />
        <Box flex={1}>
          <Text tone="success" testID={`week-day-${day.date}-workout`}>
            {t('week:day.workoutDone')}
          </Text>
        </Box>
      </Box>
    );
  }
  if (!planned) {
    return null;
  }
  return (
    <Text tone="secondary" testID={`week-day-${day.date}-workout`}>
      {day.when === 'past' ? t('week:day.workoutMissed') : t('week:day.workoutPending')}
    </Text>
  );
}

/** Un día de la semana: cómo se llama, si es hoy, sus comidas y su entreno. */
export function WeekDayCard({ day, hasDiet }: Props) {
  const { t } = useTranslation(['week']);
  return (
    <Card testID={`week-day-${day.date}`}>
      <Box row wrap align="center" justify="space-between" gap={3}>
        <Column min="text">
          <Text variant="heading">{formatLocalWeekday(day.date)}</Text>
        </Column>
        {day.when === 'today' ? (
          <Text variant="label" tone="brand" testID={`week-day-${day.date}-today`}>
            {t('week:day.today')}
          </Text>
        ) : null}
      </Box>
      {hasDiet ? <MealsLine meals={day.meals} when={day.when} date={day.date} /> : null}
      <WorkoutLine day={day} />
    </Card>
  );
}
