import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm } from 'react-hook-form';

import { useTranslation } from '@/core/i18n';
import { useToast } from '@/features/feedback';
import { Box, Button, Input, RadioOption, Text } from '@/ui/primitives';

import {
  DAY_NAME_MAX_LENGTH,
  MEAL_LABEL_MAX_LENGTH,
  MEAL_TYPES,
  type MealType,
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
import { useAddDay, useAddMeal } from '../hooks/use-plan-structure';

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
      <Controller
        control={control}
        name="name"
        render={({ field, fieldState }) => {
          const code = fieldState.error?.message;
          return (
            <Input
              testID="day-name"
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
      <Button
        label={t('plans:builder.days.add')}
        onPress={() => void submit()}
        loading={addDay.isPending}
        fullWidth
      />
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
  const labels = useMealTypeLabels();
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
                    testID={`meal-type-${type}`}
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
              testID="meal-label"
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
