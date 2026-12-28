import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm, type Control } from 'react-hook-form';

import { useTranslation } from '@/core/i18n';
import { Box, Button, Column, Input } from '@/ui/primitives';

import { EXERCISE_NOTES_MAX_LENGTH } from '../domain/plan-structure';
import {
  isRoutineFormErrorCode,
  routineFormSchema,
  toRoutineDetails,
  type RoutineDetails,
  type RoutineFormValues,
} from '../domain/routine-form';

type FieldProps = {
  control: Control<RoutineFormValues>;
  name: keyof RoutineFormValues;
  testID: string;
  label: string;
  helper?: string;
  inputMode?: 'numeric' | 'decimal';
  multiline?: boolean;
  maxLength?: number;
};

/** Un campo del formulario del ejercicio, con el texto de su error si el esquema devolvió el código de uno. */
function RoutineField({
  control,
  name,
  testID,
  label,
  helper,
  inputMode,
  multiline,
  maxLength,
}: FieldProps) {
  const { t } = useTranslation(['plans']);
  return (
    <Controller
      control={control}
      name={name}
      render={({ field, fieldState }) => {
        const code = fieldState.error?.message;
        return (
          <Input
            testID={testID}
            label={label}
            helper={helper}
            value={field.value}
            onChangeText={field.onChange}
            inputMode={inputMode}
            multiline={multiline}
            maxLength={maxLength}
            autoCapitalize={multiline === true ? 'sentences' : undefined}
            error={isRoutineFormErrorCode(code) ? t(`plans:builder.validation.${code}`) : undefined}
          />
        );
      }}
    />
  );
}

type Props = {
  /** El valor con el que empiezan los campos (series y repeticiones de partida al añadir, lo guardado al editar). */
  initial: RoutineFormValues;
  /** El texto del botón principal y el nombre que oye el lector de pantalla (dice a qué ejercicio afecta). */
  submitLabel: string;
  submitAccessibilityLabel?: string;
  pending: boolean;
  onSubmit: (details: RoutineDetails) => void;
  cancelLabel: string;
  onCancel: () => void;
  /** Identifica el formulario y prefija el de cada campo (`<testID>-sets`…): en la lista puede haber varios abiertos. */
  testID: string;
};

/**
 * Los detalles de un ejercicio de rutina (T4.12, ADR 0039): series, repeticiones (mínimo y máximo), descanso en segundos, RPE
 * objetivo y una nota. Solo el número de series y el mínimo de repeticiones son obligatorios; con el máximo vacío las repeticiones
 * son las mismas. Los números se escriben con dígitos (el RPE admite coma o punto) y cada campo muestra su error al enviar: lo
 * que no pasa la validación del esquema no llega a la base de datos, cuyas comprobaciones dicen lo mismo.
 */
export function ExerciseDetailsForm({
  initial,
  submitLabel,
  submitAccessibilityLabel,
  pending,
  onSubmit,
  cancelLabel,
  onCancel,
  testID,
}: Props) {
  const { t } = useTranslation(['plans']);
  const { control, handleSubmit } = useForm<RoutineFormValues>({
    resolver: zodResolver(routineFormSchema),
    defaultValues: initial,
  });

  const submit = handleSubmit((values) => {
    const details = toRoutineDetails(values);
    if (details !== null) {
      onSubmit(details);
    }
  });

  return (
    <Box gap={3} testID={testID}>
      <RoutineField
        control={control}
        name="sets"
        testID={`${testID}-sets`}
        label={t('plans:builder.routine.fields.sets')}
        inputMode="numeric"
      />
      <Box row wrap gap={3}>
        <Column min="field">
          <RoutineField
            control={control}
            name="repsMin"
            testID={`${testID}-reps-min`}
            label={t('plans:builder.routine.fields.repsMin')}
            inputMode="numeric"
          />
        </Column>
        <Column min="field">
          <RoutineField
            control={control}
            name="repsMax"
            testID={`${testID}-reps-max`}
            label={t('plans:builder.routine.fields.repsMax')}
            inputMode="numeric"
          />
        </Column>
      </Box>
      <RoutineField
        control={control}
        name="rest"
        testID={`${testID}-rest`}
        label={t('plans:builder.routine.fields.rest')}
        helper={t('plans:builder.routine.fields.restHint')}
        inputMode="numeric"
      />
      <RoutineField
        control={control}
        name="rpe"
        testID={`${testID}-rpe`}
        label={t('plans:builder.routine.fields.rpe')}
        helper={t('plans:builder.routine.fields.rpeHint')}
        inputMode="decimal"
      />
      <RoutineField
        control={control}
        name="notes"
        testID={`${testID}-notes`}
        label={t('plans:builder.routine.fields.notes')}
        helper={t('plans:builder.routine.fields.notesHint')}
        multiline
        maxLength={EXERCISE_NOTES_MAX_LENGTH}
      />
      <Box row wrap gap={2}>
        <Button
          testID={`${testID}-save`}
          label={submitLabel}
          accessibilityLabel={submitAccessibilityLabel}
          onPress={() => void submit()}
          loading={pending}
        />
        <Button variant="secondary" label={cancelLabel} onPress={onCancel} />
      </Box>
    </Box>
  );
}
