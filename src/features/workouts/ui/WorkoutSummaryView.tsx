import { useRouter } from 'expo-router';

import { useTranslation } from '@/core/i18n';
import { formatLocalDay } from '@/core/utils/format-date';
import { formatDecimal } from '@/core/utils/format-number';
import { Box, Button, Card, Text } from '@/ui/primitives';

import { durationParts } from '../domain/finish';
import type { WorkoutDay } from '../domain/routine';
import type { WorkoutSession } from '../domain/session';
import { summarizeWorkout } from '../domain/summary';
import { useSetText } from './set-text';

type StatProps = { readonly testID: string; readonly label: string; readonly value: string };

/** Una cifra del resumen: la etiqueta y el valor, que el lector de pantalla lee juntos («Series: 12»). */
function Stat({ testID, label, value }: StatProps) {
  const { t } = useTranslation(['workouts']);
  return (
    <Box
      gap={1}
      accessible
      accessibilityLabel={t('workouts:summary.stat', { label, value })}
      testID={testID}
    >
      <Text variant="label" tone="secondary">
        {label}
      </Text>
      <Text variant="heading">{value}</Text>
    </Box>
  );
}

type Props = {
  readonly session: WorkoutSession;
  /** El día de la rutina del entreno: da el nombre y el orden de los ejercicios. */
  readonly day: WorkoutDay;
};

/**
 * El resumen de un entreno terminado (T5.5, ADR 0054), de solo lectura: cuánto duró, cuántas series y repeticiones hizo, el
 * volumen (carga × repeticiones, solo si alguna serie llevó carga), cuántos ejercicios del día hizo y, por ejercicio, sus series.
 * Cuenta solo lo registrado de los ejercicios que el día tiene todavía. «Volver a Hoy» deja la pila de entreno.
 */
export function WorkoutSummaryView({ session, day }: Props) {
  const { t } = useTranslation(['workouts']);
  const router = useRouter();
  const setText = useSetText();
  const summary = summarizeWorkout(
    session,
    session.sets,
    day.exercises.map((exercise) => ({ id: exercise.id, name: exercise.name })),
  );

  const durationText = () => {
    if (summary.durationSeconds === null) {
      return null;
    }
    const { hours, minutes } = durationParts(summary.durationSeconds);
    if (hours > 0) {
      return t('workouts:summary.durationHoursMinutes', { hours, minutes });
    }
    return minutes === 0
      ? t('workouts:summary.durationLessThanMinute')
      : t('workouts:summary.durationMinutes', { count: minutes });
  };
  const duration = durationText();

  return (
    <Box gap={4} testID="workout-summary">
      <Box gap={1}>
        <Text
          variant="title"
          accessibilityRole="header"
          accessibilityLiveRegion="polite"
          testID="summary-title"
        >
          {t('workouts:summary.title')}
        </Text>
        <Text tone="secondary">
          {t('workouts:summary.date', { date: formatLocalDay(session.localDate) })}
        </Text>
      </Box>
      <Card>
        <Box row wrap gap={4}>
          {duration === null ? null : (
            <Stat
              testID="summary-duration"
              label={t('workouts:summary.duration')}
              value={duration}
            />
          )}
          <Stat
            testID="summary-sets"
            label={t('workouts:summary.sets')}
            value={formatDecimal(summary.setCount, 0)}
          />
          <Stat
            testID="summary-reps"
            label={t('workouts:summary.reps')}
            value={formatDecimal(summary.repsTotal, 0)}
          />
          {summary.volumeKg === null ? null : (
            <Stat
              testID="summary-volume"
              label={t('workouts:summary.volume')}
              value={t('workouts:summary.volumeValue', { value: formatDecimal(summary.volumeKg) })}
            />
          )}
          <Stat
            testID="summary-exercises"
            label={t('workouts:summary.exercises')}
            value={t('workouts:summary.exercisesValue', {
              done: summary.exercises.length,
              total: summary.plannedExercises,
            })}
          />
        </Box>
      </Card>
      {summary.exercises.length === 0 ? (
        <Text tone="secondary" testID="summary-none">
          {t('workouts:summary.none')}
        </Text>
      ) : (
        summary.exercises.map((exercise) => (
          <Card key={exercise.exerciseId} testID={`summary-exercise-${exercise.exerciseId}`}>
            <Text variant="heading" accessibilityRole="header">
              {exercise.name}
            </Text>
            {exercise.sets.map((set) => (
              <Text key={set.id} testID={`summary-set-${exercise.exerciseId}-${set.setIndex}`}>
                {set.rpe === null
                  ? t('workouts:summary.setLine', {
                      number: set.setIndex,
                      detail: setText(set),
                    })
                  : t('workouts:summary.setLineRpe', {
                      number: set.setIndex,
                      detail: setText(set),
                      rpe: formatDecimal(set.rpe, 1),
                    })}
              </Text>
            ))}
          </Card>
        ))
      )}
      <Button
        testID="summary-back"
        label={t('workouts:summary.back')}
        onPress={() => {
          router.dismissTo('/client');
        }}
        fullWidth
      />
    </Box>
  );
}
