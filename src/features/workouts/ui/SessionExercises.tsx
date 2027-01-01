import { View } from 'react-native';

import { useTranslation } from '@/core/i18n';
import { Text } from '@/ui/primitives';
import { createStyles } from '@/ui/theme';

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
  /** El ejercicio que se ve. */
  readonly visibleId: string | undefined;
  /** Todas las series registradas del entreno. */
  readonly sets: readonly SetLog[];
  readonly timer: RestTimer;
};

const useStyles = createStyles(() => ({ hidden: { display: 'none' } }));

/**
 * Los ejercicios del día del entreno en curso (T5.4/T5.5): cada uno con sus series y, si se hizo en un entreno anterior TERMINADO
 * del mismo día de la rutina, lo que se hizo «la última vez». Ese dato es de apoyo: mientras carga, o si falla (sin red), no se
 * enseña y no se avisa; el entreno sigue igual. Se ve uno cada vez (ADR 0110), pero los demás siguen montados y ocultos: lo escrito sin
 * guardar y las filas añadidas siguen ahí al volver.
 */
export function SessionExercises({ logId, day, visibleId, sets, timer }: Props) {
  const { t } = useTranslation(['workouts']);
  const styles = useStyles();
  const recent = useRecentWorkouts(day.id);
  const history = recent.data ?? [];
  if (day.exercises.length === 0) {
    return <Text tone="secondary">{t('workouts:day.noExercises')}</Text>;
  }
  return (
    <View>
      {day.exercises.map((exercise) => (
        <View key={exercise.id} style={exercise.id === visibleId ? undefined : styles.hidden}>
          <ExerciseSets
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
        </View>
      ))}
    </View>
  );
}
