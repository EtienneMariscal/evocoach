import { zodResolver } from '@hookform/resolvers/zod';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Controller, useForm, type Control, type FieldPath } from 'react-hook-form';

import { mapSupabaseError, type AppErrorCode } from '@/core/errors';
import { useTranslation } from '@/core/i18n';
import { isWaitingForNetwork } from '@/core/query';
import { useToast } from '@/features/feedback';
import { Button, Input, Screen, StackHeader, Text, type InputProps } from '@/ui/primitives';

import {
  EMPTY_EXERCISE_FORM,
  EXERCISE_EQUIPMENT_MAX_LENGTH,
  EXERCISE_GROUP_MAX_LENGTH,
  EXERCISE_INSTRUCTIONS_MAX_LENGTH,
  EXERCISE_NAME_MAX_LENGTH,
  EXERCISE_VIDEO_URL_MAX_LENGTH,
  exerciseFormSchema,
  exerciseToFormValues,
  isExerciseFormErrorCode,
  toExerciseInput,
  type ExerciseFormValues,
} from '../domain/exercise-form';
import { useExercise, useSaveExercise } from '../hooks/use-exercise';
import { EditLoading, EditStatus } from './FormParts';

type FieldProps = Omit<InputProps, 'value' | 'onChangeText' | 'error' | 'label'> & {
  control: Control<ExerciseFormValues>;
  name: FieldPath<ExerciseFormValues>;
  label: string;
};

/** Un `Input` enlazado a un campo del formulario, con el error de validación traducido (el del esquema es un CÓDIGO). */
function Field({ control, name, ...inputProps }: FieldProps) {
  const { t } = useTranslation(['library']);
  return (
    <Controller
      control={control}
      name={name}
      render={({ field, fieldState }) => {
        const code = fieldState.error?.message;
        return (
          <Input
            {...inputProps}
            value={field.value}
            onChangeText={field.onChange}
            error={
              isExerciseFormErrorCode(code)
                ? t(`library:exerciseForm.validation.${code}`)
                : undefined
            }
          />
        );
      }}
    />
  );
}

type FormProps = {
  /** Los valores de partida: vacíos al crear, los del ejercicio al editar. */
  initial: ExerciseFormValues;
  /** El `id` del ejercicio que se edita; sin él se crea uno. */
  exerciseId?: string;
};

/** El formulario de un ejercicio propio: lo comparten el alta y la edición. */
function ExerciseForm({ initial, exerciseId }: FormProps) {
  const { t } = useTranslation(['library']);
  const router = useRouter();
  const { showError } = useToast();
  const save = useSaveExercise(exerciseId);
  const { control, handleSubmit } = useForm<ExerciseFormValues>({
    resolver: zodResolver(exerciseFormSchema),
    defaultValues: initial,
  });

  const submit = handleSubmit((values) => {
    const input = toExerciseInput(values);
    if (input === null) {
      return;
    }
    save.mutate(input, {
      onSuccess: () => {
        router.back();
      },
      onError: (error) => {
        showError(error, {
          onRetry: () => {
            void submit();
          },
        });
      },
    });
  });

  return (
    <Screen density="pro">
      <Text tone="secondary">{t('library:exerciseForm.intro')}</Text>
      <Field
        control={control}
        name="name"
        testID="exercise-name"
        label={t('library:exerciseForm.fields.name')}
        autoCapitalize="sentences"
        maxLength={EXERCISE_NAME_MAX_LENGTH}
      />
      <Field
        control={control}
        name="muscleGroup"
        testID="exercise-group"
        label={t('library:exerciseForm.fields.muscleGroup')}
        autoCapitalize="sentences"
        maxLength={EXERCISE_GROUP_MAX_LENGTH}
      />
      <Field
        control={control}
        name="equipment"
        testID="exercise-equipment"
        label={t('library:exerciseForm.fields.equipment')}
        autoCapitalize="sentences"
        maxLength={EXERCISE_EQUIPMENT_MAX_LENGTH}
      />
      <Field
        control={control}
        name="instructions"
        testID="exercise-instructions"
        label={t('library:exerciseForm.fields.instructions')}
        autoCapitalize="sentences"
        maxLength={EXERCISE_INSTRUCTIONS_MAX_LENGTH}
        multiline
      />
      <Field
        control={control}
        name="videoUrl"
        testID="exercise-video"
        label={t('library:exerciseForm.fields.videoUrl')}
        helper={t('library:exerciseForm.videoUrlHint')}
        keyboardType="url"
        autoCapitalize="none"
        autoCorrect={false}
        maxLength={EXERCISE_VIDEO_URL_MAX_LENGTH}
      />
      <Button
        label={
          exerciseId === undefined
            ? t('library:exerciseForm.save')
            : t('library:exerciseForm.saveChanges')
        }
        onPress={() => void submit()}
        loading={save.isPending}
        fullWidth
      />
    </Screen>
  );
}

/** Alta de un ejercicio propio (T4.5). */
export function NewExerciseScreen() {
  const { t } = useTranslation(['library']);
  return (
    <>
      <StackHeader title={t('library:exerciseForm.newTitle')} />
      <ExerciseForm initial={EMPTY_EXERCISE_FORM} />
    </>
  );
}

/** Edición de un ejercicio propio (T4.5): carga la ficha por el `id` de la ruta y enseña el formulario con sus valores. */
export function EditExerciseScreen() {
  const { t } = useTranslation(['library', 'errors']);
  const params = useLocalSearchParams<{ id: string }>();
  const id = Array.isArray(params.id) ? (params.id[0] ?? '') : params.id;
  const exercise = useExercise(id);

  const header = <StackHeader title={t('library:exerciseForm.editTitle')} />;

  if (exercise.data === undefined) {
    const failure: AppErrorCode | null = exercise.isError
      ? mapSupabaseError(exercise.error).code
      : isWaitingForNetwork(exercise)
        ? 'network'
        : null;
    if (failure !== null) {
      return (
        <>
          {header}
          <EditStatus
            message={t(`errors:${failure}`)}
            onRetry={() => {
              void exercise.refetch();
            }}
          />
        </>
      );
    }
    return (
      <>
        {header}
        <EditLoading message={t('library:exerciseForm.loading')} />
      </>
    );
  }
  if (exercise.data === null) {
    return (
      <>
        {header}
        <EditStatus message={t('library:exerciseForm.notFound')} />
      </>
    );
  }
  if (!exercise.data.isOwn) {
    return (
      <>
        {header}
        <EditStatus message={t('library:exerciseForm.catalogReadonly')} />
      </>
    );
  }
  return (
    <>
      {header}
      <ExerciseForm
        key={exercise.data.id}
        initial={exerciseToFormValues(exercise.data)}
        exerciseId={exercise.data.id}
      />
    </>
  );
}
