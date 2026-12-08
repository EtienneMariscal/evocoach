import { useLocalSearchParams } from 'expo-router';
import { ScrollView } from 'react-native';

import { useTranslation } from '@/core/i18n';
import { Box, Screen, StackHeader, Text } from '@/ui/primitives';

import { restToStart } from '../domain/rest-timer';
import { findWorkoutDay } from '../domain/routine';
import { useActiveRoutine } from '../hooks/use-active-routine';
import { useRestTimer } from '../hooks/use-rest-timer';
import { useWorkoutSession } from '../hooks/use-workout-session';
import { useDayTitle } from './day-title';
import { ExerciseSets } from './ExerciseSets';
import { MissingNotice } from './MissingNotice';
import { RestTimerBar } from './RestTimerBar';
import { RoutineStatus } from './RoutineStatus';

/**
 * El entreno en curso (T5.4, ADR 0052): ruta `client/workout/session/[logId]` con el id del ENTRENO (`workout_logs.id`). Enseña
 * los ejercicios del día de la rutina a que corresponde, cada uno con una fila por serie (carga, repeticiones y RPE, que se
 * guardan una a una), y el descanso entre series arriba, fijo, mientras se baja por la lista. Lee el entreno con sus series y la
 * rutina vigente (la misma consulta que «Hoy»). Si el entreno o su día ya no existen (otro dispositivo, otra versión de la
 * rutina) lo dice y deja volver a «Hoy». Terminar el entreno y su resumen son T5.5: por ahora queda «en curso».
 */
export function WorkoutSessionScreen() {
  const { t } = useTranslation(['workouts']);
  const params = useLocalSearchParams<{ logId: string }>();
  const logId = Array.isArray(params.logId) ? (params.logId[0] ?? '') : params.logId;
  const session = useWorkoutSession(logId);
  const routine = useActiveRoutine();
  const timer = useRestTimer();
  const dayTitle = useDayTitle();

  if (session.data === undefined || routine.data === undefined) {
    return (
      <Screen>
        <StackHeader title={t('workouts:session.title')} />
        <RoutineStatus query={session.data === undefined ? session : routine} />
      </Screen>
    );
  }
  if (session.data === null) {
    return (
      <Screen>
        <StackHeader title={t('workouts:session.title')} />
        <MissingNotice message={t('workouts:session.missing')} />
      </Screen>
    );
  }
  const found = routine.data === null ? null : findWorkoutDay(routine.data, session.data.planDayId);
  if (routine.data === null || found === null) {
    return (
      <Screen>
        <StackHeader title={t('workouts:session.title')} />
        <MissingNotice message={t('workouts:session.dayGone')} />
      </Screen>
    );
  }
  const { id: sessionId, sets } = session.data;
  return (
    <Screen scroll={false} testID="workout-session">
      <StackHeader title={dayTitle(found.day, found.number)} />
      <Text variant="label" tone="secondary">
        {t('workouts:session.title')}
      </Text>
      <RestTimerBar timer={timer} />
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentInsetAdjustmentBehavior="automatic"
        testID="workout-session-scroll"
      >
        <Box gap={4}>
          {found.day.exercises.length === 0 ? (
            <Text tone="secondary">{t('workouts:day.noExercises')}</Text>
          ) : (
            found.day.exercises.map((exercise) => (
              <ExerciseSets
                key={exercise.id}
                logId={sessionId}
                exercise={exercise}
                sets={sets}
                onNewSetSaved={(restSeconds) => {
                  const seconds = restToStart(restSeconds);
                  if (seconds !== null) {
                    timer.start(seconds);
                  }
                }}
              />
            ))
          )}
        </Box>
      </ScrollView>
    </Screen>
  );
}
