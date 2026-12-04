import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState, type ComponentType } from 'react';

import { useTranslation } from '@/core/i18n';
import { useToast } from '@/features/feedback';
import { Box, Screen, StackHeader, Text } from '@/ui/primitives';

import {
  DEFAULT_ROUTINE_FORM,
  type PickedExercise,
  type RoutineDetails,
} from '../domain/routine-form';
import { useAddExercise } from '../hooks/use-plan-structure';
import { ExerciseDetailsForm } from './ExerciseDetailsForm';

/**
 * El selector de ejercicios que pone la ruta (`ExercisePicker` de `features/library`): `plans` no importa de `library` porque la
 * Biblioteca ya importa de `plans` (sus plantillas) y sería un ciclo. Quien lo pone es `src/app` (ADR 0039, como ADR 0036).
 */
export type ExercisePickerComponent = ComponentType<{
  onSelect: (exercise: PickedExercise) => void;
}>;

const firstParam = (value: string | string[] | undefined): string =>
  Array.isArray(value) ? (value[0] ?? '') : (value ?? '');

/**
 * Añadir un ejercicio a un día de rutina (T4.12, ADR 0039), en dos pasos en la misma pantalla: elegir el ejercicio con el selector
 * y decir las series, las repeticiones, el descanso, el RPE y la nota. Al guardar vuelve al plan, que se relee. El día llega por
 * la ruta (`?day=`).
 */
export function AddExerciseScreen({ picker: Picker }: { picker: ExercisePickerComponent }) {
  const { t } = useTranslation(['plans']);
  const router = useRouter();
  const { showError } = useToast();
  const params = useLocalSearchParams<{ id: string; day: string }>();
  const planId = firstParam(params.id);
  const dayId = firstParam(params.day);
  const addExercise = useAddExercise(planId);
  const [exercise, setExercise] = useState<PickedExercise | null>(null);

  const header = <StackHeader title={t('plans:builder.routine.addTitle')} />;

  if (exercise === null) {
    return (
      <>
        {header}
        <Picker onSelect={setExercise} />
      </>
    );
  }

  const save = (details: RoutineDetails) => {
    addExercise.mutate(
      { dayId, exerciseId: exercise.id, ...details },
      {
        onSuccess: () => {
          router.back();
        },
        onError: (error) => {
          showError(error, {
            onRetry: () => {
              save(details);
            },
          });
        },
      },
    );
  };

  const description =
    exercise.muscleGroup !== null && exercise.equipment !== null
      ? t('plans:builder.routine.pickedDetails', {
          group: exercise.muscleGroup,
          equipment: exercise.equipment,
        })
      : (exercise.muscleGroup ?? exercise.equipment);
  return (
    <>
      {header}
      <Screen density="pro">
        <Box gap={1} testID="picked-exercise">
          <Text variant="heading">{exercise.name}</Text>
          {description === null ? null : <Text tone="secondary">{description}</Text>}
        </Box>
        <ExerciseDetailsForm
          testID="exercise-form"
          initial={DEFAULT_ROUTINE_FORM}
          submitLabel={t('plans:builder.routine.add')}
          submitAccessibilityLabel={t('plans:builder.routine.addNamed', {
            exercise: exercise.name,
          })}
          pending={addExercise.isPending}
          onSubmit={save}
          cancelLabel={t('plans:builder.routine.chooseAnother')}
          onCancel={() => {
            setExercise(null);
          }}
        />
      </Screen>
    </>
  );
}
