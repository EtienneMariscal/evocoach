import { View } from 'react-native';

import { useTranslation } from '@/core/i18n';
import { formatLocalWeekday } from '@/core/utils/format-date';
import { Box, Card, Icon, ProgressBar, Text } from '@/ui/primitives';
import { createStyles, useTheme, type Density } from '@/ui/theme';

import type { WeekView } from '../domain/week';
import { summarizeWeek, type SummaryDay } from '../domain/week-summary';
import { useWeek } from '../hooks/use-week';

const useStyles = createStyles((theme) => ({
  day: { flex: 1, alignItems: 'center', gap: theme.space[1] },
  circle: {
    width: '100%',
    maxWidth: theme.size.weekDay,
    aspectRatio: 1,
    borderRadius: theme.radius.full,
    borderWidth: theme.borderWidth.strong,
    borderColor: 'transparent',
    backgroundColor: theme.color.bg.subtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  trained: { backgroundColor: theme.color.brand.accent },
  today: { borderColor: theme.color.text.primary },
  meals: { width: '60%', height: theme.size.progress.bar },
  dot: {
    width: theme.space[3],
    height: theme.space[3],
    borderRadius: theme.radius.full,
    backgroundColor: theme.color.brand.accent,
  },
  bar: { width: theme.space[4] },
}));

/** Un día dicho con palabras, para el lector de pantalla: «Lunes 7: Entreno hecho, 2 de 3 comidas». */
function useDaySentence(): (day: SummaryDay) => string {
  const { t } = useTranslation(['week']);
  return (day) => {
    const parts: string[] = [];
    if (day.workout.done) {
      parts.push(t('week:day.workoutDone'));
    } else if (day.workout.planned) {
      parts.push(day.when === 'past' ? t('week:day.workoutMissed') : t('week:day.workoutPending'));
    } else if (day.mark === 'rest') {
      parts.push(t('week:summary.rest'));
    }
    if (day.meals.kind === 'day' && day.meals.planned > 0) {
      parts.push(
        day.when === 'future'
          ? t('week:summary.mealsPlanned', { count: day.meals.planned })
          : t('week:summary.meals', { done: day.meals.done, count: day.meals.planned }),
      );
    }
    return t('week:summary.day', {
      day: formatLocalWeekday(day.date),
      detail: parts.length === 0 ? t('week:summary.nothing') : parts.join(', '),
    });
  };
}

function Day({ day }: { day: SummaryDay }) {
  const { t } = useTranslation(['week']);
  const theme = useTheme();
  const styles = useStyles();
  const letters = [
    t('week:summary.letters.monday'),
    t('week:summary.letters.tuesday'),
    t('week:summary.letters.wednesday'),
    t('week:summary.letters.thursday'),
    t('week:summary.letters.friday'),
    t('week:summary.letters.saturday'),
    t('week:summary.letters.sunday'),
  ];
  const isToday = day.when === 'today';
  // Siete días en una fila: el sitio es fijo y la letra crece menos.
  const fixed = { maxFontSizeMultiplier: theme.maxFixedScale.control };
  return (
    <View style={styles.day}>
      <Text variant="label" tone={isToday ? 'primary' : 'secondary'} {...fixed}>
        {letters[day.weekday - 1]}
      </Text>
      <View
        testID={`week-summary-${day.date}`}
        style={[
          styles.circle,
          day.mark === 'trained' ? styles.trained : undefined,
          isToday ? styles.today : undefined,
        ]}
      >
        {day.mark === 'number' ? (
          <Text variant="secondary" numeric {...fixed}>
            {Number(day.date.slice(-2))}
          </Text>
        ) : (
          <Icon
            name={day.mark === 'trained' ? 'check' : 'moon'}
            size="sm"
            tone={day.mark === 'trained' ? 'onBrand' : 'secondary'}
          />
        )}
      </View>
      <View style={styles.meals}>
        {day.meals.kind === 'day' && day.meals.planned > 0 ? (
          <ProgressBar
            ratio={day.meals.done / day.meals.planned}
            testID={`week-summary-${day.date}-meals`}
          />
        ) : null}
      </View>
    </View>
  );
}

/** «Esta semana»: los siete días con el entreno en el círculo y las comidas hechas en la barra de debajo. La ven el cliente en «Hoy» y su profesional en la ficha. */
export function WeekCard({ week, density = 'client' }: { week: WeekView; density?: Density }) {
  const { t } = useTranslation(['week']);
  const styles = useStyles();
  const sentence = useDaySentence();
  const { days, workouts, hasMeals } = summarizeWeek(week);
  const hasWorkouts = workouts !== null || days.some((day) => day.workout.done);
  return (
    <Card density={density} testID="week-summary">
      <Box row wrap justify="space-between" gap={2}>
        <Text variant="label" tone="secondary" accessibilityRole="header">
          {t('week:thisWeek')}
        </Text>
        {workouts === null ? null : (
          <Text variant="label" tone="secondary" testID="week-summary-workouts">
            {t('week:summary.workouts', { done: workouts.done, count: workouts.planned })}
          </Text>
        )}
      </Box>
      <Box
        row
        gap={1}
        accessible
        accessibilityRole="image"
        accessibilityLabel={days.map(sentence).join('. ')}
        testID="week-summary-days"
      >
        {days.map((day) => (
          <Day key={day.date} day={day} />
        ))}
      </Box>
      <Box
        row
        wrap
        gap={3}
        importantForAccessibility="no-hide-descendants"
        accessibilityElementsHidden
      >
        {hasWorkouts ? (
          <Box row align="center" gap={2}>
            <View style={styles.dot} />
            <Text variant="caption" tone="secondary">
              {t('week:day.workoutDone')}
            </Text>
          </Box>
        ) : null}
        {hasMeals ? (
          <Box row align="center" gap={2}>
            <View style={styles.bar}>
              <ProgressBar ratio={1} />
            </View>
            <Text variant="caption" tone="secondary">
              {t('week:summary.mealsLegend')}
            </Text>
          </Box>
        ) : null}
      </Box>
    </Card>
  );
}

/**
 * La semana del cliente en «Hoy» (ADR 0105). La une la ruta, porque `week` ya importa de `today`. Es un resumen: sin datos todavía, o si no
 * se han podido leer, no ocupa sitio; el detalle, el fallo y su «Reintentar» están en la pestaña «Plan».
 */
export function WeekSummaryCard() {
  const { state } = useWeek();
  if (state.kind !== 'ready' || (!state.hasDiet && !state.hasRoutine)) {
    return null;
  }
  return <WeekCard week={state.week} />;
}
