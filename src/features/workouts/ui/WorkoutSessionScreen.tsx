import { useLocalSearchParams } from 'expo-router';

import { useTranslation } from '@/core/i18n';
import { useRefreshErrorToast } from '@/features/feedback';
import { Screen, StackHeader } from '@/ui/primitives';

import { findWorkoutDay } from '../domain/routine';
import { useActiveRoutine } from '../hooks/use-active-routine';
import { useWorkoutSession } from '../hooks/use-workout-session';
import { ActiveWorkout } from './ActiveWorkout';
import { useDayTitle } from './day-title';
import { MissingNotice } from './MissingNotice';
import { RoutineStatus } from './RoutineStatus';
import { WorkoutSummaryView } from './WorkoutSummaryView';

/**
 * El entreno en curso (T5.4, ADR 0052): ruta `client/workout/session/[logId]` con el id del ENTRENO (`workout_logs.id`). Lee el entreno con
 * sus series y la rutina vigente (la misma consulta que «Hoy») y lo enseña un ejercicio cada vez (`ActiveWorkout`, ADR 0110). Un
 * entreno que ya no está en curso (se acaba de terminar, o se abre uno terminado) enseña su resumen, de solo lectura. Si el entreno o
 * su día ya no existen (otro dispositivo, otra versión de la rutina) lo dice y deja volver a «Hoy».
 */
export function WorkoutSessionScreen() {
  const { t } = useTranslation(['workouts']);
  const params = useLocalSearchParams<{ logId: string }>();
  const logId = Array.isArray(params.logId) ? (params.logId[0] ?? '') : params.logId;
  const session = useWorkoutSession(logId);
  useRefreshErrorToast(session);
  const routine = useActiveRoutine();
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
      <ActiveWorkout key={session.data.id} session={session.data} day={found.day} />
    </Screen>
  );
}
