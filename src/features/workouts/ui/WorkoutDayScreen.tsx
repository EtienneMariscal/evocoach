import { useLocalSearchParams, useRouter } from 'expo-router';

import { useTranslation } from '@/core/i18n';
import { useRefreshErrorToast } from '@/features/feedback';
import { Card, Screen, StackHeader, Text } from '@/ui/primitives';

import { findWorkoutDay, type WorkoutExercise } from '../domain/routine';
import { useActiveRoutine } from '../hooks/use-active-routine';
import { useDayTitle } from './day-title';
import { spokenLines, useExerciseLines } from './exercise-lines';
import { ExerciseLinesView } from './ExerciseLinesView';
import { MissingNotice } from './MissingNotice';
import { RoutineStatus } from './RoutineStatus';
import { StartWorkout } from './StartWorkout';

/** Un ejercicio del día: lo que toca hacer y su nota; la tarjeta entera abre su ficha. */
function ExerciseCard({ exercise }: { exercise: WorkoutExercise }) {
  const { t } = useTranslation(['workouts']);
  const router = useRouter();
  const lines = useExerciseLines(exercise);
  return (
    <Card
      testID={`workout-exercise-${exercise.id}`}
      accessibilityLabel={spokenLines(exercise.name, lines)}
      accessibilityHint={t('workouts:day.openExerciseHint')}
      onPress={() => {
        router.push(`/client/workout/exercise/${exercise.id}`);
      }}
    >
      <Text variant="heading">{exercise.name}</Text>
      <ExerciseLinesView lines={lines} />
      {exercise.notes === null ? null : (
        <Text variant="secondary" tone="secondary">
          {exercise.notes}
        </Text>
      )}
    </Card>
  );
}

/**
 * Un día de la rutina del cliente (T5.3, ADR 0049): ruta `client/workout/[dayId]` con el id del DÍA (`plan_days.id`). Enseña sus
 * ejercicios por orden con series, repeticiones, descanso, RPE y nota; cada uno abre su ficha. Lee de la misma consulta que
 * «Hoy» (la rutina vigente, ya en caché si se llega desde ahí). Si el día ya no está (el profesional publicó otra versión) lo
 * dice y deja volver a «Hoy». Con ejercicios ofrece «Empezar entreno» o «Continuar entreno» (T5.4, ADR 0052).
 */
export function WorkoutDayScreen() {
  const { t } = useTranslation(['workouts']);
  const params = useLocalSearchParams<{ dayId: string }>();
  const dayId = Array.isArray(params.dayId) ? (params.dayId[0] ?? '') : params.dayId;
  const routine = useActiveRoutine();
  useRefreshErrorToast(routine);
  const dayTitle = useDayTitle();

  if (routine.data === undefined) {
    return (
      <Screen>
        <StackHeader title={t('workouts:title')} />
        <RoutineStatus query={routine} />
      </Screen>
    );
  }
  const found = routine.data === null ? null : findWorkoutDay(routine.data, dayId);
  if (routine.data === null || found === null) {
    return (
      <Screen>
        <StackHeader title={t('workouts:title')} />
        <MissingNotice message={t('workouts:missing.day')} />
      </Screen>
    );
  }
  return (
    <Screen testID="workout-day">
      <StackHeader title={dayTitle(found.day, found.number)} />
      <Text tone="secondary">{routine.data.name}</Text>
      {found.day.exercises.length === 0 ? (
        <Text tone="secondary">{t('workouts:day.noExercises')}</Text>
      ) : (
        <>
          <StartWorkout dayId={found.day.id} />
          {found.day.exercises.map((exercise) => (
            <ExerciseCard key={exercise.id} exercise={exercise} />
          ))}
        </>
      )}
    </Screen>
  );
}
