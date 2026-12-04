import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm, type Control } from 'react-hook-form';

import { useTranslation } from '@/core/i18n';
import { useToast } from '@/features/feedback';
import { Box, Button, Input, RadioOption, Text } from '@/ui/primitives';

import {
  DAY_NAME_MAX_LENGTH,
  MEAL_LABEL_MAX_LENGTH,
  MEAL_TYPES,
  type DietMeal,
  type MealType,
  type PlanDay,
} from '../domain/plan-structure';
import {
  EMPTY_DAY_FORM,
  EMPTY_MEAL_FORM,
  dayFormSchema,
  isStructureFormErrorCode,
  mealFormSchema,
  toDayInput,
  toMealInput,
  type DayFormValues,
  type MealFormValues,
} from '../domain/structure-forms';
import { isStaleEdit } from '../domain/stale-edit';
import { useAddDay, useAddMeal, useUpdateDay, useUpdateMeal } from '../hooks/use-plan-structure';

/** Los nombres de los tipos de comida. Un mapa literal: el comprobador de claves no ve las compuestas. */
export function useMealTypeLabels(): Record<MealType, string> {
  const { t } = useTranslation(['plans']);
  return {
    breakfast: t('plans:mealTypes.breakfast'),
    mid_morning: t('plans:mealTypes.mid_morning'),
    lunch: t('plans:mealTypes.lunch'),
    snack: t('plans:mealTypes.snack'),
    dinner: t('plans:mealTypes.dinner'),
    other: t('plans:mealTypes.other'),
  };
}

/** El nombre opcional de un día: lo comparten el alta y la edición (cada uno con su `testID`, para que no se repitan en pantalla). */
function DayNameField({ control, testID }: { control: Control<DayFormValues>; testID: string }) {
  const { t } = useTranslation(['plans']);
  return (
    <Controller
      control={control}
      name="name"
      render={({ field, fieldState }) => {
        const code = fieldState.error?.message;
        return (
          <Input
            testID={testID}
            label={t('plans:builder.days.nameLabel')}
            helper={t('plans:builder.days.nameHint')}
            value={field.value}
            onChangeText={field.onChange}
            autoCapitalize="sentences"
            maxLength={DAY_NAME_MAX_LENGTH}
            error={
              isStructureFormErrorCode(code) ? t(`plans:builder.validation.${code}`) : undefined
            }
          />
        );
      }}
    />
  );
}

/** Los campos de una comida: su tipo (un `radiogroup`) y su nombre opcional. Los `testID` llevan `prefix` en la edición. */
function MealFields({ control, prefix }: { control: Control<MealFormValues>; prefix: string }) {
  const { t } = useTranslation(['plans']);
  const labels = useMealTypeLabels();
  return (
    <>
      <Controller
        control={control}
        name="mealType"
        render={({ field, fieldState }) => {
          const code = fieldState.error?.message;
          return (
            <Box gap={1}>
              <Text variant="label">{t('plans:builder.meals.typeLabel')}</Text>
              <Box accessibilityRole="radiogroup">
                {MEAL_TYPES.map((type) => (
                  <RadioOption
                    key={type}
                    testID={`${prefix}meal-type-${type}`}
                    label={labels[type]}
                    selected={field.value === type}
                    onSelect={() => {
                      field.onChange(type);
                    }}
                  />
                ))}
              </Box>
              {isStructureFormErrorCode(code) ? (
                <Text tone="danger" accessibilityRole="alert" accessibilityLiveRegion="polite">
                  {t(`plans:builder.validation.${code}`)}
                </Text>
              ) : null}
            </Box>
          );
        }}
      />
      <Controller
        control={control}
        name="label"
        render={({ field, fieldState }) => {
          const code = fieldState.error?.message;
          return (
            <Input
              testID={`${prefix}meal-label`}
              label={t('plans:builder.meals.labelLabel')}
              helper={t('plans:builder.meals.labelHint')}
              value={field.value}
              onChangeText={field.onChange}
              autoCapitalize="sentences"
              maxLength={MEAL_LABEL_MAX_LENGTH}
              error={
                isStructureFormErrorCode(code) ? t(`plans:builder.validation.${code}`) : undefined
              }
            />
          );
        }}
      />
    </>
  );
}

/** Añade un día al final del plan: un nombre opcional. */
export function AddDayForm({ planId }: { planId: string }) {
  const { t } = useTranslation(['plans']);
  const { showError } = useToast();
  const addDay = useAddDay(planId);
  const { control, handleSubmit, reset } = useForm<DayFormValues>({
    resolver: zodResolver(dayFormSchema),
    defaultValues: EMPTY_DAY_FORM,
  });

  const submit = handleSubmit((values) => {
    const input = toDayInput(values);
    if (input === null) {
      return;
    }
    addDay.mutate(input, {
      onSuccess: () => {
        reset(EMPTY_DAY_FORM);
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
    <Box gap={3} testID="add-day-form">
      <DayNameField control={control} testID="day-name" />
      <Button
        label={t('plans:builder.days.add')}
        onPress={() => void submit()}
        loading={addDay.isPending}
        fullWidth
      />
    </Box>
  );
}

type EditDayProps = {
  planId: string;
  day: PlanDay;
  /** El nombre del día (o «Día N»), para que el botón diga a qué día se refiere. */
  title: string;
  onDone: () => void;
};

/** Cambia el nombre de un día (T4.11): vacío lo deja sin nombre. */
export function EditDayForm({ planId, day, title, onDone }: EditDayProps) {
  const { t } = useTranslation(['plans']);
  const { showError } = useToast();
  const updateDay = useUpdateDay(planId);
  const { control, handleSubmit } = useForm<DayFormValues>({
    resolver: zodResolver(dayFormSchema),
    defaultValues: { name: day.name ?? '' },
  });

  const submit = handleSubmit((values) => {
    const input = toDayInput(values);
    if (input === null) {
      return;
    }
    updateDay.mutate(
      { ...input, dayId: day.id, updatedAt: day.updatedAt },
      {
        onSuccess: onDone,
        onError: (error) => {
          // Otro cambió el día antes (T4.14): se cierra el formulario para ver lo que hay ahora.
          if (isStaleEdit(error)) {
            onDone();
          }
          showError(error, {
            onRetry: () => {
              void submit();
            },
          });
        },
      },
    );
  });

  return (
    <Box gap={3} testID={`edit-day-form-${day.id}`}>
      <DayNameField control={control} testID={`edit-day-name-${day.id}`} />
      <Box row wrap gap={2}>
        <Button
          testID={`edit-day-save-${day.id}`}
          label={t('plans:builder.days.save')}
          accessibilityLabel={t('plans:builder.days.saveFor', { name: title })}
          onPress={() => void submit()}
          loading={updateDay.isPending}
        />
        <Button variant="secondary" label={t('plans:builder.days.cancel')} onPress={onDone} />
      </Box>
    </Box>
  );
}

type AddMealProps = {
  planId: string;
  dayId: string;
  /** El nombre del día, para que el botón diga a qué día se añade. */
  dayTitle: string;
  onDone: () => void;
};

/** Añade una comida al final de un día: su tipo (obligatorio) y un nombre opcional. */
export function AddMealForm({ planId, dayId, dayTitle, onDone }: AddMealProps) {
  const { t } = useTranslation(['plans']);
  const { showError } = useToast();
  const addMeal = useAddMeal(planId);
  const { control, handleSubmit } = useForm<MealFormValues>({
    resolver: zodResolver(mealFormSchema),
    defaultValues: EMPTY_MEAL_FORM,
  });

  const submit = handleSubmit((values) => {
    const input = toMealInput(values);
    if (input === null) {
      return;
    }
    addMeal.mutate(
      { ...input, dayId },
      {
        onSuccess: onDone,
        onError: (error) => {
          showError(error, {
            onRetry: () => {
              void submit();
            },
          });
        },
      },
    );
  });

  return (
    <Box gap={3} testID={`add-meal-form-${dayId}`}>
      <MealFields control={control} prefix="" />
      <Box row wrap gap={2}>
        <Button
          label={t('plans:builder.meals.save')}
          accessibilityLabel={t('plans:builder.meals.saveFor', { day: dayTitle })}
          onPress={() => void submit()}
          loading={addMeal.isPending}
        />
        <Button variant="secondary" label={t('plans:builder.meals.cancel')} onPress={onDone} />
      </Box>
    </Box>
  );
}

type EditMealProps = {
  planId: string;
  meal: DietMeal;
  /** El nombre de la comida (con su tipo), para que el botón diga a qué comida se refiere. */
  title: string;
  onDone: () => void;
};

/** Cambia el tipo y el nombre de una comida (T4.11). Sus alimentos no se tocan. */
export function EditMealForm({ planId, meal, title, onDone }: EditMealProps) {
  const { t } = useTranslation(['plans']);
  const { showError } = useToast();
  const updateMeal = useUpdateMeal(planId);
  const { control, handleSubmit } = useForm<MealFormValues>({
    resolver: zodResolver(mealFormSchema),
    defaultValues: { mealType: meal.mealType, label: meal.label ?? '' },
  });

  const submit = handleSubmit((values) => {
    const input = toMealInput(values);
    if (input === null) {
      return;
    }
    updateMeal.mutate(
      { ...input, mealId: meal.id, updatedAt: meal.updatedAt },
      {
        onSuccess: onDone,
        onError: (error) => {
          // Otra persona cambió la comida antes (T4.14): se cierra el formulario para ver lo que hay ahora.
          if (isStaleEdit(error)) {
            onDone();
          }
          showError(error, {
            onRetry: () => {
              void submit();
            },
          });
        },
      },
    );
  });

  return (
    <Box gap={3} testID={`edit-meal-form-${meal.id}`}>
      <MealFields control={control} prefix={`edit-${meal.id}-`} />
      <Box row wrap gap={2}>
        <Button
          testID={`edit-meal-save-${meal.id}`}
          label={t('plans:builder.meals.saveEdit')}
          accessibilityLabel={t('plans:builder.meals.saveEditFor', { name: title })}
          onPress={() => void submit()}
          loading={updateMeal.isPending}
        />
        <Button variant="secondary" label={t('plans:builder.meals.cancel')} onPress={onDone} />
      </Box>
    </Box>
  );
}
