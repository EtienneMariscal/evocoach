import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect, useState } from 'react';
import { Alert } from 'react-native';
import { Controller, useForm } from 'react-hook-form';

import { useTranslation } from '@/core/i18n';
import { uuidv7 } from '@/core/utils/uuid';
import { useToast } from '@/features/feedback';
import { Box, Button, Column, Input, Text } from '@/ui/primitives';

import { formatReps, type WorkoutExercise } from '../domain/routine';
import type { SetLog } from '../domain/session';
import {
  isSetFormErrorCode,
  setFormSchema,
  setToValues,
  toSetInput,
  type SetFormValues,
} from '../domain/set-form';
import { useSaveSet } from '../hooks/use-workout-session';

type Props = {
  readonly logId: string;
  readonly exercise: WorkoutExercise;
  /** El número de la serie dentro del ejercicio (desde 1). */
  readonly setIndex: number;
  /** La serie ya registrada con ese número, si la hay. */
  readonly saved: SetLog | undefined;
  /** Se llama al registrar una serie NUEVA (no al corregir una que ya estaba): con el descanso del ejercicio. */
  readonly onNewSetSaved: (restSeconds: number | null) => void;
};

/**
 * Una serie de un ejercicio del entreno (T5.4, ADR 0052): carga (kg), repeticiones y RPE, con su botón de guardar. Cada serie se
 * guarda por separado, en cuanto se pulsa su botón (nada espera al final del entreno). Ya guardada, el botón pasa a «Actualizar» y
 * aparece «Borrar». La fila dice «Guardada» en TEXTO cuando la serie está guardada en el dispositivo (la cola la envía al servidor). Si falla, el aviso lleva el texto
 * de su código y «Reintentar», y los campos conservan lo escrito.
 */
export function SetRow({ logId, exercise, setIndex, saved, onNewSetSaved }: Props) {
  const { t } = useTranslation(['workouts']);
  const { showError } = useToast();
  const { save, remove, isPending } = useSaveSet(logId);
  // El id de la serie si aún no existe: el mismo en cada reintento, así repetir el guardado no crea dos series.
  const [newId] = useState(() => uuidv7());
  const initial = setToValues(saved);
  const { control, handleSubmit, reset } = useForm<SetFormValues>({
    resolver: zodResolver(setFormSchema),
    defaultValues: initial,
  });

  // Los campos siguen a lo guardado: al guardar (con el texto normalizado), al corregirla otro dispositivo y al borrarla (vacíos).
  const { weight, reps, rpe } = initial;
  useEffect(() => {
    reset({ weight, reps, rpe });
  }, [reset, weight, reps, rpe]);

  const send = async (values: SetFormValues) => {
    const input = toSetInput(values);
    if (input === null) {
      return;
    }
    try {
      await save({ id: saved?.id ?? newId, routineExerciseId: exercise.id, setIndex, ...input });
      if (saved === undefined) {
        onNewSetSaved(exercise.restSeconds);
      }
    } catch (error) {
      showError(error, {
        onRetry: () => {
          void submit();
        },
      });
    }
  };
  const submit = () => handleSubmit(send)();

  const removeSaved = async (set: SetLog) => {
    try {
      await remove(set);
    } catch (error) {
      showError(error, {
        onRetry: () => {
          void removeSaved(set);
        },
      });
    }
  };
  const confirmRemove = () => {
    if (saved === undefined) {
      return;
    }
    const set = saved;
    Alert.alert(
      t('workouts:session.set.removeTitle', { number: setIndex, name: exercise.name }),
      t('workouts:session.set.removeMessage'),
      [
        { text: t('workouts:session.set.cancel'), style: 'cancel' },
        {
          text: t('workouts:session.set.removeConfirm'),
          style: 'destructive',
          onPress: () => {
            void removeSaved(set);
          },
        },
      ],
    );
  };

  const errorText = (code: unknown) =>
    isSetFormErrorCode(code) ? t(`workouts:session.validation.${code}`) : undefined;

  // Cada serie de cada ejercicio tiene estos tres campos: sin decir de cuál son, con el lector de pantalla se oirían todos iguales.
  const fieldName = (field: string) =>
    t('workouts:session.set.fieldFor', { field, number: setIndex, name: exercise.name });

  return (
    <Box gap={2} testID={`set-row-${exercise.id}-${setIndex}`}>
      <Box row wrap align="center" justify="space-between" gap={2}>
        <Text variant="bodyStrong">{t('workouts:session.set.title', { number: setIndex })}</Text>
        {/* El hueco está siempre: así, al guardar, el lector de pantalla dice «Guardada» sin ir a buscarlo. */}
        <Box accessibilityLiveRegion="polite">
          {saved === undefined ? null : (
            <Text variant="label" tone="secondary" testID={`set-saved-${exercise.id}-${setIndex}`}>
              {t('workouts:session.set.saved')}
            </Text>
          )}
        </Box>
      </Box>
      <Box row wrap gap={2}>
        <Column min="field">
          <Controller
            control={control}
            name="weight"
            render={({ field, fieldState }) => (
              <Input
                testID={`set-weight-${exercise.id}-${setIndex}`}
                label={t('workouts:session.set.weight')}
                accessibilityLabel={fieldName(t('workouts:session.set.weight'))}
                value={field.value}
                onChangeText={field.onChange}
                inputMode="decimal"
                autoCorrect={false}
                autoCapitalize="none"
                maxLength={8}
                error={errorText(fieldState.error?.message)}
              />
            )}
          />
        </Column>
        <Column min="field">
          <Controller
            control={control}
            name="reps"
            render={({ field, fieldState }) => (
              <Input
                testID={`set-reps-${exercise.id}-${setIndex}`}
                label={t('workouts:session.set.reps')}
                accessibilityLabel={fieldName(t('workouts:session.set.reps'))}
                placeholder={formatReps(exercise.repsMin, exercise.repsMax)}
                value={field.value}
                onChangeText={field.onChange}
                inputMode="numeric"
                autoCorrect={false}
                autoCapitalize="none"
                maxLength={3}
                error={errorText(fieldState.error?.message)}
              />
            )}
          />
        </Column>
        <Column min="field">
          <Controller
            control={control}
            name="rpe"
            render={({ field, fieldState }) => (
              <Input
                testID={`set-rpe-${exercise.id}-${setIndex}`}
                label={t('workouts:session.set.rpe')}
                accessibilityLabel={fieldName(t('workouts:session.set.rpe'))}
                value={field.value}
                onChangeText={field.onChange}
                inputMode="decimal"
                autoCorrect={false}
                autoCapitalize="none"
                maxLength={4}
                error={errorText(fieldState.error?.message)}
              />
            )}
          />
        </Column>
      </Box>
      <Box row wrap gap={2}>
        <Button
          testID={`set-save-${exercise.id}-${setIndex}`}
          label={
            saved === undefined
              ? t('workouts:session.set.save', { number: setIndex })
              : t('workouts:session.set.update', { number: setIndex })
          }
          accessibilityLabel={
            saved === undefined
              ? t('workouts:session.set.saveFor', { number: setIndex, name: exercise.name })
              : t('workouts:session.set.updateFor', { number: setIndex, name: exercise.name })
          }
          onPress={() => void submit()}
          loading={isPending}
        />
        {saved === undefined ? null : (
          <Button
            testID={`set-remove-${exercise.id}-${setIndex}`}
            variant="secondary"
            label={t('workouts:session.set.remove', { number: setIndex })}
            accessibilityLabel={t('workouts:session.set.removeFor', {
              number: setIndex,
              name: exercise.name,
            })}
            onPress={confirmRemove}
            disabled={isPending}
          />
        )}
      </Box>
    </Box>
  );
}
