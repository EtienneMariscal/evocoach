import { Box, Text } from '@/ui/primitives';

import { useTranslation } from '@/core/i18n';

import { lastTimeFor } from '../domain/last-time';
import { restToStart } from '../domain/rest-timer';
import type { WorkoutDay } from '../domain/routine';
import type { SetLog } from '../domain/session';
import type { RestTimer } from '../hooks/use-rest-timer';
import { useRecentWorkouts } from '../hooks/use-workout-session';
import { ExerciseSets } from './ExerciseSets';

type Props = {
  readonly logId: string;
  readonly day: WorkoutDay;
  /** Todas las series registradas del entreno. */
  readonly sets: readonly SetLog[];
  readonly timer: RestTimer;
};

/**
 * Los ejercicios del día del entreno en curso (T5.4/T5.5): cada uno con sus series y, si se hizo en un entreno anterior TERMINADO
 * del mismo día de la rutina, lo que se hizo «la última vez». Ese dato es de apoyo: mientras carga, o si falla (sin red), no se
 * enseña y no se avisa; el entreno sigue igual.
 */
export function SessionExercises({ logId, day, sets, timer }: Props) {
  const { t } = useTranslation(['workouts']);
  const recent = useRecentWorkouts(day.id);
  const history = recent.data ?? [];
  if (day.exercises.length === 0) {
    return <Text tone="secondary">{t('workouts:day.noExercises')}</Text>;
  }
  return (
    <Box gap={4}>
      {day.exercises.map((exercise) => (
        <ExerciseSets
          key={exercise.id}
          logId={logId}
          exercise={exercise}
          sets={sets}
          lastTime={lastTimeFor(history, exercise.id)}
          onNewSetSaved={(restSeconds) => {
            const seconds = restToStart(restSeconds);
            if (seconds !== null) {
              timer.start(seconds);
            }
          }}
        />
      ))}
    </Box>
  );
}
