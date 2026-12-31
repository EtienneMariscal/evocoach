import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect, useState } from 'react';
import { Alert } from 'react-native';
import { useForm, useFormState } from 'react-hook-form';

import { useTranslation } from '@/core/i18n';
import { uuidv7 } from '@/core/utils/uuid';
import { useToast } from '@/features/feedback';

import type { PastSet } from '../domain/last-time';
import type { WorkoutExercise } from '../domain/routine';
import type { SetLog } from '../domain/session';
import {
  isBlank,
  isSetFormErrorCode,
  setFormSchema,
  setToValues,
  toSetInput,
  type SetFormValues,
} from '../domain/set-form';
import { useSaveSet } from '../hooks/use-workout-session';

export type SetRowProps = {
  readonly logId: string;
  readonly exercise: WorkoutExercise;
  /** El número de la serie dentro del ejercicio (desde 1). */
  readonly setIndex: number;
  /** La serie ya registrada con ese número, si la hay. */
  readonly saved: SetLog | undefined;
  /** Esa misma serie la última vez que se hizo el ejercicio, si se sabe. */
  readonly previous: PastSet | null;
  /** Se llama al registrar una serie NUEVA (no al corregir una que ya estaba): con el descanso del ejercicio. */
  readonly onNewSetSaved: (restSeconds: number | null) => void;
};

/**
 * Lo que se puede hacer con una serie (T5.4, ADR 0052), se pinte en la tabla o en su ficha (ADR 0109): escribirla, guardarla, corregirla, borrarla y copiar lo de la
 * última vez. Cada serie se guarda por separado, en cuanto se pulsa su botón. Si falla, el aviso lleva el texto de su código y «Reintentar», y los campos conservan
 * lo escrito.
 */
export function useSetEditor({ logId, exercise, setIndex, saved, onNewSetSaved }: SetRowProps) {
  const { t } = useTranslation(['workouts']);
  const { showError } = useToast();
  const { save, remove, isPending } = useSaveSet(logId);
  // El id de la serie si aún no existe: el mismo en cada reintento, así repetir el guardado no crea dos series.
  const [newId] = useState(() => uuidv7());
  const initial = setToValues(saved);
  const { control, handleSubmit, reset, setValue, getValues } = useForm<SetFormValues>({
    resolver: zodResolver(setFormSchema),
    defaultValues: initial,
  });
  const { isDirty, errors } = useFormState({ control });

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
      // También si se ha guardado lo mismo escrito de otra forma («72.5»): lo guardado no cambia y los campos no se enterarían.
      reset(setToValues(input));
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

  const errorText = (field: keyof SetFormValues) => {
    const code = errors[field]?.message;
    return isSetFormErrorCode(code) ? t(`workouts:session.validation.${code}`) : undefined;
  };

  return {
    control,
    isPending,
    /** Lo escrito no es lo guardado. */
    isDirty,
    errorText,
    /** Cada serie de cada ejercicio tiene los mismos campos: sin decir de cuál son, con el lector de pantalla se oirían todos iguales. */
    fieldName: (field: string) =>
      t('workouts:session.set.fieldFor', { field, number: setIndex, name: exercise.name }),
    submit: () => {
      void submit();
    },
    confirmRemove,
    isBlank: () => isBlank(getValues()),
    /** Escribe la carga y las repeticiones de la última vez, sin guardarlas. */
    copy: (set: PastSet) => {
      const values = setToValues({ ...set, rpe: null });
      setValue('weight', values.weight, { shouldDirty: true, shouldValidate: true });
      setValue('reps', values.reps, { shouldDirty: true, shouldValidate: true });
    },
  };
}
