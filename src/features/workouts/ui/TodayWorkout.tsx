import { useRouter } from 'expo-router';

import { useTranslation } from '@/core/i18n';
import { formatLongDate } from '@/core/utils/format-date';
import { localDateToDate } from '@/core/utils/local-date';
import { useRefreshErrorToast } from '@/features/feedback';
import { Box, Card, Text } from '@/ui/primitives';

import { workoutView, type WorkoutDay, type WorkoutPlan } from '../domain/routine';
import { useActiveRoutine, useRefreshRoutineOnFocus } from '../hooks/use-active-routine';
import { useDayTitle } from './day-title';
import { RoutineStatus } from './RoutineStatus';
import { WorkoutDayList } from './WorkoutDayList';

type TodayCardProps = { plan: WorkoutPlan; day: WorkoutDay; number: number };

/** El día que toca hoy: su nombre y cuántos ejercicios lleva; la tarjeta entera abre el entreno (T5.3). */
function TodayDayCard({ plan, day, number }: TodayCardProps) {
  const { t } = useTranslation(['workouts']);
  const router = useRouter();
  const title = useDayTitle()(day, number);
  const count = day.exercises.length;
  if (count === 0) {
    return (
      <Card testID="today-workout">
        <Text variant="label" tone="secondary">
          {t('workouts:today.label')}
        </Text>
        <Text tone="secondary">
          {t('workouts:today.noExercises', { day: title, plan: plan.name })}
        </Text>
      </Card>
    );
  }
  return (
    <Card
      testID="today-workout"
      accessibilityLabel={t('workouts:today.open', { day: title, count })}
      accessibilityHint={t('workouts:today.openHint')}
      onPress={() => {
        router.push(`/client/workout/${day.id}`);
      }}
    >
      <Text variant="label" tone="secondary">
        {t('workouts:today.label')}
      </Text>
      <Text variant="heading">{title}</Text>
      <Text variant="secondary" tone="secondary">
        {t('workouts:today.summary', { plan: plan.name, count })}
      </Text>
    </Card>
  );
}

/**
 * El entreno de hoy en la pestaña «Hoy» (T5.3, ADR 0049), debajo de la dieta. Sin rutina vigente NO enseña nada: no todos los
 * clientes entrenan con su profesional, y «Todavía no tienes dieta» ya dice que no hay plan. Con rutina:
 *   - le toca un día (por su día de la semana): una tarjeta que abre ese día;
 *   - hay días de la semana pero hoy no toca ninguno: lo dice y deja abrir cualquier otro día;
 *   - ningún día tiene día de la semana: son sesiones y se elige (no rotan por el calendario como las comidas);
 *   - sin días o aún sin empezar: lo dice. Mientras lee, «cargando»; si falla, el error con «Reintentar».
 * Vuelve a leer la rutina cada vez que la pestaña recupera el foco.
 */
export function TodayWorkout({ today }: { today: string }) {
  const { t } = useTranslation(['workouts']);
  const routine = useActiveRoutine();
  useRefreshErrorToast(routine);
  useRefreshRoutineOnFocus();

  if (routine.data === undefined) {
    return <RoutineStatus query={routine} />;
  }
  const view = workoutView(routine.data, today);
  switch (view.kind) {
    case 'none':
      return null;
    case 'empty':
      return <Text tone="secondary">{t('workouts:empty', { name: view.plan.name })}</Text>;
    case 'not-started': {
      const startsOn = localDateToDate(view.startsOn);
      return (
        <Text tone="secondary">
          {t('workouts:notStarted', {
            name: view.plan.name,
            date: startsOn === null ? view.startsOn : formatLongDate(startsOn),
          })}
        </Text>
      );
    }
    case 'day':
      return <TodayDayCard plan={view.plan} day={view.day} number={view.number} />;
    case 'rest':
      return (
        <Box gap={3}>
          <Text tone="secondary">{t('workouts:rest', { name: view.plan.name })}</Text>
          <Text variant="heading">{t('workouts:days.other')}</Text>
          <WorkoutDayList plan={view.plan} />
        </Box>
      );
    case 'choose':
      return (
        <Box gap={3}>
          <Text variant="heading">{t('workouts:choose.title', { name: view.plan.name })}</Text>
          <Text tone="secondary">{t('workouts:choose.hint')}</Text>
          <WorkoutDayList plan={view.plan} />
        </Box>
      );
  }
}
