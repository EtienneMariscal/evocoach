import { useRouter } from 'expo-router';

import { useTranslation } from '@/core/i18n';
import { Button, Card, Text } from '@/ui/primitives';

import type { PlanDay } from '../domain/plan-structure';
import { DayHeader } from './DayHeader';
import { ExerciseRow } from './ExerciseRow';
import { AddDayForm } from './StructureForms';
import { useDayTitle } from './use-day-title';

type DayCardProps = {
  planId: string;
  day: PlanDay;
  /** Todos los días del plan, por orden. */
  days: readonly PlanDay[];
  editable: boolean;
};

/**
 * Un día de la rutina: su nombre con sus «Opciones» (T4.11), sus ejercicios por orden y, si el plan se puede editar, «Añadir
 * ejercicio», que abre el selector de la biblioteca en su propia pantalla (`add-exercise?day=`).
 */
function RoutineDayCard({ planId, day, days, editable }: DayCardProps) {
  const { t } = useTranslation(['plans']);
  const router = useRouter();
  const title = useDayTitle()(days, day.id);
  const exerciseIds = day.exercises.map((exercise) => exercise.id);
  return (
    <Card density="pro" testID={`day-${day.id}`}>
      <DayHeader
        planId={planId}
        kind="routine"
        day={day}
        title={title}
        days={days}
        editable={editable}
      />
      {day.exercises.length === 0 ? (
        <Text tone="secondary">{t('plans:builder.routine.noExercises')}</Text>
      ) : (
        day.exercises.map((exercise) => (
          <ExerciseRow
            key={exercise.id}
            planId={planId}
            dayId={day.id}
            exercise={exercise}
            exerciseIds={exerciseIds}
            editable={editable}
          />
        ))
      )}
      {editable ? (
        <Button
          testID={`add-exercise-${day.id}`}
          variant="secondary"
          label={t('plans:builder.routine.addExercise')}
          accessibilityLabel={t('plans:builder.routine.addTo', { day: title })}
          onPress={() => {
            router.push(`/professional/plan/${planId}/add-exercise?day=${day.id}`);
          }}
        />
      ) : null}
    </Card>
  );
}

type Props = {
  planId: string;
  days: readonly PlanDay[];
  editable: boolean;
};

/**
 * La estructura de una RUTINA (T4.12, ADR 0039): los días y los ejercicios de cada día con sus series, repeticiones, descanso y
 * RPE objetivo, con altas al final, y con «Opciones» en cada ejercicio para subirlo, bajarlo y duplicarlo (T4.13, ADR 0040). Sin
 * objetivos ni totales: eso es de la dieta.
 */
export function RoutineBuilder({ planId, days, editable }: Props) {
  const { t } = useTranslation(['plans']);
  return (
    <>
      {days.length === 0 ? (
        <Text tone="secondary">{t('plans:builder.routine.daysEmpty')}</Text>
      ) : null}
      {days.map((day) => (
        <RoutineDayCard key={day.id} planId={planId} day={day} days={days} editable={editable} />
      ))}
      {editable ? <AddDayForm planId={planId} /> : null}
    </>
  );
}
