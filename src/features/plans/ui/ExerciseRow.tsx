import { useState } from 'react';

import { useTranslation } from '@/core/i18n';
import { formatDecimal } from '@/core/utils/format-number';
import { useToast } from '@/features/feedback';
import { Box, Button, Text } from '@/ui/primitives';

import { RPE_DECIMALS, type RoutineExercise } from '../domain/plan-structure';
import { formatReps, routineToFormValues, type RoutineDetails } from '../domain/routine-form';
import { isStaleEdit } from '../domain/stale-edit';
import { useRemoveExercise, useUpdateExercise } from '../hooks/use-plan-structure';
import { ExerciseDetailsForm } from './ExerciseDetailsForm';
import { ExerciseOrderActions } from './ExerciseOrderActions';
import { OptionsToggle } from './StructureActions';

type Props = {
  planId: string;
  /** El día al que pertenece (lo que se manda a reordenar). */
  dayId: string;
  exercise: RoutineExercise;
  /** Los ids de TODOS los ejercicios del día, por orden. */
  exerciseIds: readonly string[];
  /** El plan admite cambios (no está archivado): sin esto el ejercicio solo se lee. */
  editable: boolean;
};

/**
 * Un ejercicio de un día de rutina: su nombre (la copia que guardó la base de datos), las series y repeticiones, el descanso y el RPE
 * si los tiene y la nota. Si el plan se puede editar, «Editar» (series, repeticiones, descanso, RPE y nota; el ejercicio no cambia)
 * y «Quitar», y «Opciones» para subirlo, bajarlo y duplicarlo (T4.13, ADR 0040). Un ejercicio que se borró del catálogo conserva su
 * nombre y también se puede editar.
 */
export function ExerciseRow({ planId, dayId, exercise, exerciseIds, editable }: Props) {
  const { t } = useTranslation(['plans']);
  const { showError } = useToast();
  const [editing, setEditing] = useState(false);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const update = useUpdateExercise(planId);
  const remove = useRemoveExercise(planId);
  const name = exercise.exerciseName;

  const removeExercise = () => {
    remove.mutate(
      { exerciseRowId: exercise.id },
      {
        onError: (error) => {
          showError(error, { onRetry: removeExercise });
        },
      },
    );
  };

  const save = (details: RoutineDetails) => {
    update.mutate(
      { ...details, exerciseRowId: exercise.id, updatedAt: exercise.updatedAt },
      {
        onSuccess: () => {
          setEditing(false);
        },
        onError: (error) => {
          // Otro cambió el ejercicio antes (T4.14): se cierra el formulario para ver lo que hay ahora, no se deja volver a guardar a ciegas.
          if (isStaleEdit(error)) {
            setEditing(false);
          }
          showError(error, {
            onRetry: () => {
              save(details);
            },
          });
        },
      },
    );
  };

  return (
    <Box testID={`exercise-row-${exercise.id}`} gap={1}>
      <Text variant="bodyStrong">{name}</Text>
      <Text variant="secondary" tone="secondary">
        {t('plans:builder.routine.volume', {
          count: exercise.sets,
          reps: formatReps(exercise.repsMin, exercise.repsMax),
        })}
      </Text>
      {exercise.restSeconds === null && exercise.targetRpe === null ? null : (
        <Box row wrap gap={3}>
          {exercise.restSeconds === null ? null : (
            <Text variant="secondary" tone="secondary">
              {t('plans:builder.routine.rest', { seconds: exercise.restSeconds })}
            </Text>
          )}
          {exercise.targetRpe === null ? null : (
            <Text variant="secondary" tone="secondary">
              {t('plans:builder.routine.rpe', {
                rpe: formatDecimal(exercise.targetRpe, RPE_DECIMALS),
              })}
            </Text>
          )}
        </Box>
      )}
      {exercise.notes === null ? null : (
        <Text variant="secondary" tone="secondary">
          {exercise.notes}
        </Text>
      )}
      {!editable ? null : editing ? (
        <ExerciseDetailsForm
          testID={`edit-exercise-${exercise.id}`}
          initial={routineToFormValues(exercise)}
          submitLabel={t('plans:builder.routine.saveEdit')}
          submitAccessibilityLabel={t('plans:builder.routine.saveEditFor', { exercise: name })}
          pending={update.isPending}
          onSubmit={save}
          cancelLabel={t('plans:builder.routine.cancel')}
          onCancel={() => {
            setEditing(false);
          }}
        />
      ) : (
        <Box row wrap gap={2}>
          <Button
            testID={`change-exercise-${exercise.id}`}
            variant="secondary"
            label={t('plans:builder.actions.edit')}
            accessibilityLabel={t('plans:builder.actions.editFor', { name })}
            disabled={remove.isPending}
            onPress={() => {
              setEditing(true);
            }}
          />
          <Button
            testID={`remove-exercise-${exercise.id}`}
            variant="secondary"
            label={t('plans:builder.routine.remove')}
            accessibilityLabel={t('plans:builder.routine.removeFor', { exercise: name })}
            onPress={removeExercise}
            loading={remove.isPending}
          />
          <OptionsToggle
            testID={`exercise-options-${exercise.id}`}
            name={name}
            open={optionsOpen}
            onToggle={() => {
              setOptionsOpen(!optionsOpen);
            }}
          />
        </Box>
      )}
      {editable && !editing && optionsOpen ? (
        <ExerciseOrderActions
          planId={planId}
          dayId={dayId}
          exerciseRowId={exercise.id}
          name={name}
          exerciseIds={exerciseIds}
          onDone={() => {
            setOptionsOpen(false);
          }}
        />
      ) : null}
    </Box>
  );
}
