import { useLocalSearchParams } from 'expo-router';
import { Linking } from 'react-native';

import { AppError } from '@/core/errors';
import { useTranslation } from '@/core/i18n';
import { useRefreshErrorToast, useToast } from '@/features/feedback';
import { Button, Card, Screen, StackHeader, Text } from '@/ui/primitives';

import { findWorkoutExercise, type ExerciseInfo, type WorkoutExercise } from '../domain/routine';
import { useActiveRoutine } from '../hooks/use-active-routine';
import { useExerciseLines } from './exercise-lines';
import { ExerciseLinesView } from './ExerciseLinesView';
import { MissingNotice } from './MissingNotice';
import { RoutineStatus } from './RoutineStatus';

/** Lo que dice el catálogo del ejercicio (grupo, material, cómo se hace) y, si lo hay, el botón del vídeo. */
function CatalogInfo({ info }: { info: ExerciseInfo }) {
  const { t } = useTranslation(['workouts']);
  const { showError } = useToast();
  const hasDetails = info.muscleGroup !== null || info.equipment !== null;
  const { videoUrl } = info;
  return (
    <>
      {hasDetails ? (
        <Card>
          <Text variant="heading">{t('workouts:detail.about')}</Text>
          {info.muscleGroup === null ? null : (
            <Text>{t('workouts:detail.muscleGroup', { value: info.muscleGroup })}</Text>
          )}
          {info.equipment === null ? null : (
            <Text>{t('workouts:detail.equipment', { value: info.equipment })}</Text>
          )}
        </Card>
      ) : null}
      {info.instructions === null ? null : (
        <Card>
          <Text variant="heading">{t('workouts:detail.instructions')}</Text>
          <Text>{info.instructions}</Text>
        </Card>
      )}
      {videoUrl === null ? null : (
        <Button
          testID="exercise-video"
          variant="secondary"
          label={t('workouts:detail.video')}
          accessibilityHint={t('workouts:detail.videoHint')}
          onPress={() => {
            Linking.openURL(videoUrl).catch(() => {
              showError(new AppError('unknown'));
            });
          }}
          fullWidth
        />
      )}
    </>
  );
}

/** El contenido de la ficha de un ejercicio que sí está en la rutina. */
function ExerciseDetail({ exercise }: { exercise: WorkoutExercise }) {
  const { t } = useTranslation(['workouts']);
  const lines = useExerciseLines(exercise);
  return (
    <Screen testID="workout-exercise-detail">
      <StackHeader title={exercise.name} />
      <Card>
        <Text variant="heading">{t('workouts:detail.plan')}</Text>
        <ExerciseLinesView lines={lines} />
      </Card>
      {exercise.notes === null ? null : (
        <Card>
          <Text variant="heading">{t('workouts:detail.notes')}</Text>
          <Text>{exercise.notes}</Text>
        </Card>
      )}
      {exercise.info === null ? null : <CatalogInfo info={exercise.info} />}
    </Screen>
  );
}

/**
 * La ficha de un ejercicio de la rutina del cliente (T5.3, ADR 0049): ruta `client/workout/exercise/[id]` con el id de la fila
 * de la rutina (`routine_exercises.id`). Series, repeticiones, descanso y RPE; la nota del profesional; y lo que el catálogo
 * sabe del ejercicio (grupo muscular, material, instrucciones, vídeo) si el cliente puede leerlo. El vídeo se abre fuera de la
 * app, solo si es `https://`. Si el ejercicio ya no está (el profesional publicó otra versión), lo dice y deja volver a «Hoy».
 */
export function ExerciseDetailScreen() {
  const { t } = useTranslation(['workouts']);
  const params = useLocalSearchParams<{ id: string }>();
  const id = Array.isArray(params.id) ? (params.id[0] ?? '') : params.id;
  const routine = useActiveRoutine();
  useRefreshErrorToast(routine);

  if (routine.data === undefined) {
    return (
      <Screen>
        <StackHeader title={t('workouts:title')} />
        <RoutineStatus query={routine} />
      </Screen>
    );
  }
  const exercise = routine.data === null ? null : findWorkoutExercise(routine.data, id);
  if (exercise === null) {
    return (
      <Screen>
        <StackHeader title={t('workouts:title')} />
        <MissingNotice message={t('workouts:missing.exercise')} />
      </Screen>
    );
  }
  return <ExerciseDetail exercise={exercise} />;
}
