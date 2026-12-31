import { useRouter } from 'expo-router';
import { Fragment } from 'react';
import { View } from 'react-native';

import { useTranslation } from '@/core/i18n';
import { Box, ListItem } from '@/ui/primitives';
import { createStyles } from '@/ui/theme';

import type { WorkoutPlan } from '../domain/routine';
import { useDayTitle } from './day-title';

const useStyles = createStyles((theme) => ({
  list: { overflow: 'hidden' },
  separator: { height: theme.borderWidth.default, backgroundColor: theme.color.border.subtle },
}));

/** Los días de la rutina, cada uno una fila que abre su entreno (T5.3). Para cuando no hay un día que toque hoy. */
export function WorkoutDayList({ plan }: { plan: WorkoutPlan }) {
  const { t } = useTranslation(['workouts']);
  const router = useRouter();
  const styles = useStyles();
  const dayTitle = useDayTitle();
  return (
    <Box radius="xl" elevation={1} background="surface" style={styles.list}>
      {plan.days.map((day, index) => (
        <Fragment key={day.id}>
          {index === 0 ? null : <View style={styles.separator} />}
          <ListItem
            testID={`workout-day-${day.id}`}
            title={dayTitle(day, index + 1)}
            subtitle={t('workouts:days.exercises', { count: day.exercises.length })}
            accessibilityHint={t('workouts:days.openHint')}
            onPress={() => {
              router.push(`/client/workout/${day.id}`);
            }}
          />
        </Fragment>
      ))}
    </Box>
  );
}
