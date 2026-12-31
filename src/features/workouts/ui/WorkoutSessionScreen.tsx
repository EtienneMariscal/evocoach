import { useLocalSearchParams } from 'expo-router';
import { ScrollView } from 'react-native';

import { useTranslation } from '@/core/i18n';
import { useRefreshErrorToast } from '@/features/feedback';
import { Box, Screen, StackHeader, Text } from '@/ui/primitives';
import { createStyles } from '@/ui/theme';

import { findWorkoutDay } from '../domain/routine';
import { useActiveRoutine } from '../hooks/use-active-routine';
import { useRestTimer } from '../hooks/use-rest-timer';
import { useWorkoutSession } from '../hooks/use-workout-session';
import { useDayTitle } from './day-title';
import { FinishWorkout } from './FinishWorkout';
import { MissingNotice } from './MissingNotice';
import { RestTimerBar } from './RestTimerBar';
import { RoutineStatus } from './RoutineStatus';
import { SessionExercises } from './SessionExercises';
import { WorkoutSummaryView } from './WorkoutSummaryView';

const useStyles = createStyles((theme) => ({
  content: { padding: theme.density.client.margin },
}));

/**
 * El entreno en curso (T5.4, ADR 0052): ruta `client/workout/session/[logId]` con el id del ENTRENO (`workout_logs.id`). Enseña
 * los ejercicios del día de la rutina a que corresponde, cada uno con una fila por serie (carga, repeticiones y RPE, que se
 * guardan una a una), la última vez que se hizo cada uno y el descanso entre series fijo abajo (ADR 0109), mientras se baja por la lista; al
 * final, «Terminar entreno» y «Descartar entreno» (T5.5, ADR 0054). Lee el entreno con sus series y la rutina vigente (la misma
 * consulta que «Hoy»). Un entreno que ya no está en curso (se acaba de terminar, o se abre uno terminado) enseña su resumen, de
 * solo lectura, en lugar de las filas de series. Si el entreno o su día ya no existen (otro dispositivo, otra versión de la
 * rutina) lo dice y deja volver a «Hoy».
 */
export function WorkoutSessionScreen() {
  const { t } = useTranslation(['workouts']);
  const styles = useStyles();
  const params = useLocalSearchParams<{ logId: string }>();
  const logId = Array.isArray(params.logId) ? (params.logId[0] ?? '') : params.logId;
  const session = useWorkoutSession(logId);
  useRefreshErrorToast(session);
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
  const title = dayTitle(found.day, found.number);
  if (session.data.status !== 'in_progress') {
    return (
      <Screen>
        <StackHeader title={title} />
        <WorkoutSummaryView session={session.data} day={found.day} />
      </Screen>
    );
  }
  return (
    <Screen scroll={false} padded={false} testID="workout-session">
      <StackHeader title={title} />
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentInsetAdjustmentBehavior="automatic"
        testID="workout-session-scroll"
      >
        <Box gap={6} style={styles.content}>
          <Text variant="label" tone="secondary">
            {t('workouts:session.title')}
          </Text>
          <SessionExercises
            logId={session.data.id}
            day={found.day}
            sets={session.data.sets}
            timer={timer}
          />
          <FinishWorkout session={session.data} />
        </Box>
      </ScrollView>
      <RestTimerBar timer={timer} />
    </Screen>
  );
}
