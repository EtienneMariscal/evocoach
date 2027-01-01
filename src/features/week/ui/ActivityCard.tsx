import { View } from 'react-native';

import { useTranslation } from '@/core/i18n';
import { Box, Card, Text } from '@/ui/primitives';
import { createStyles, useTheme, type Density } from '@/ui/theme';

import { ACTIVITY_WEEKS, type Activity, type ActivityDay } from '../domain/activity';

const useStyles = createStyles((theme) => ({
  letter: { width: theme.space[4] },
  cell: {
    aspectRatio: 1,
    borderRadius: theme.radius.sm / 2,
    backgroundColor: theme.color.progress.track,
    alignItems: 'center',
    justifyContent: 'center',
  },
  trained: { backgroundColor: theme.color.brand.accent },
  future: { backgroundColor: 'transparent' },
  today: { borderWidth: theme.borderWidth.strong, borderColor: theme.color.text.primary },
  // Un punto dentro del cuadro, no otro tono: se distingue por la forma.
  meals: {
    width: '45%',
    aspectRatio: 1,
    borderRadius: theme.radius.full,
    backgroundColor: theme.color.brand.accent,
  },
  // En la cuadrícula se reparten el ancho; en la leyenda miden lo mismo que una letra.
  inGrid: { flex: 1 },
  inLegend: { width: theme.space[4] },
}));

type Mark = ActivityDay['mark'];

function Cell({
  mark,
  isToday = false,
  legend = false,
  testID,
}: {
  mark: Mark;
  isToday?: boolean;
  legend?: boolean;
  testID?: string;
}) {
  const styles = useStyles();
  return (
    <View
      testID={testID}
      style={[
        styles.cell,
        legend ? styles.inLegend : styles.inGrid,
        mark === 'trained' ? styles.trained : undefined,
        mark === 'future' ? styles.future : undefined,
        isToday ? styles.today : undefined,
      ]}
    >
      {mark === 'meals' ? <View style={styles.meals} /> : null}
    </View>
  );
}

/** «Constancia» (ADR 0108): qué días de las últimas doce semanas entrenó o marcó comidas. Es lo registrado, no la adherencia. */
export function ActivityCard({
  activity,
  density = 'client',
}: {
  activity: Activity;
  density?: Density;
}) {
  const { t } = useTranslation(['week']);
  const theme = useTheme();
  const styles = useStyles();
  // Una letra de cada dos: con las siete la columna se lee peor.
  const letters = [
    t('week:summary.letters.monday'),
    null,
    t('week:summary.letters.wednesday'),
    null,
    t('week:summary.letters.friday'),
    null,
    t('week:summary.letters.sunday'),
  ];
  const period = t('week:client.activity.period', { count: ACTIVITY_WEEKS });
  const trained = t('week:client.activity.trained', { count: activity.trainedDays });
  const meals = t('week:client.activity.meals', { count: activity.mealDays });
  return (
    <Card density={density} testID="activity-card">
      <Box row wrap justify="space-between" gap={2}>
        <Text variant="label" tone="secondary" accessibilityRole="header">
          {t('week:client.activity.title')}
        </Text>
        <Text variant="label" tone="secondary">
          {period}
        </Text>
      </Box>
      <Box
        gap={1}
        accessible
        accessibilityRole="image"
        accessibilityLabel={t('week:client.activity.label', { period, trained, meals })}
        testID="activity-grid"
      >
        {activity.rows.map((days, weekday) => (
          <Box key={weekday} row align="center" gap={1}>
            <View style={styles.letter}>
              {letters[weekday] === null ? null : (
                <Text
                  variant="caption"
                  tone="secondary"
                  maxFontSizeMultiplier={theme.maxFixedScale.bar}
                >
                  {letters[weekday]}
                </Text>
              )}
            </View>
            {days.map((day) => (
              <Cell
                key={day.date}
                mark={day.mark}
                isToday={day.isToday}
                testID={`activity-${day.date}-${day.mark}`}
              />
            ))}
          </Box>
        ))}
      </Box>
      <Text variant="secondary">{trained}</Text>
      <Text variant="secondary">{meals}</Text>
      <Box
        row
        wrap
        gap={3}
        importantForAccessibility="no-hide-descendants"
        accessibilityElementsHidden
      >
        <Box row align="center" gap={2}>
          <Cell mark="trained" legend />
          <Text variant="caption" tone="secondary">
            {t('week:client.activity.legendTrained')}
          </Text>
        </Box>
        <Box row align="center" gap={2}>
          <Cell mark="meals" legend />
          <Text variant="caption" tone="secondary">
            {t('week:client.activity.legendMeals')}
          </Text>
        </Box>
      </Box>
    </Card>
  );
}
