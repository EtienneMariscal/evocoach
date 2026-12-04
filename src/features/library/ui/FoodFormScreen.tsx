import { zodResolver } from '@hookform/resolvers/zod';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { Controller, useForm, type Control, type FieldPath } from 'react-hook-form';
import { ActivityIndicator } from 'react-native';

import { mapSupabaseError, type AppErrorCode } from '@/core/errors';
import { useTranslation } from '@/core/i18n';
import { isWaitingForNetwork } from '@/core/query';
import { useToast } from '@/features/feedback';
import { Box, Button, Input, Screen, Text, type InputProps } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';

import {
  EMPTY_FOOD_FORM,
  FOOD_BRAND_MAX_LENGTH,
  FOOD_NAME_MAX_LENGTH,
  foodFormSchema,
  foodToFormValues,
  isFoodFormErrorCode,
  toFoodInput,
  type FoodFormValues,
} from '../domain/food-form';
import { useFood, useSaveFood } from '../hooks/use-food';

type FieldProps = Omit<InputProps, 'value' | 'onChangeText' | 'error' | 'label'> & {
  control: Control<FoodFormValues>;
  name: FieldPath<FoodFormValues>;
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
            error={isFoodFormErrorCode(code) ? t(`library:form.validation.${code}`) : undefined}
          />
        );
      }}
    />
  );
}

/** La cabecera de las pantallas de alimento, que están fuera de las pestañas. */
function FormHeader({ title }: { title: string }) {
  const theme = useTheme();
  return (
    <Stack.Screen
      options={{
        headerShown: true,
        title,
        headerStyle: { backgroundColor: theme.color.bg.surface },
        headerTintColor: theme.color.text.primary,
        headerTitleStyle: { ...theme.typography.heading, color: theme.color.text.primary },
        contentStyle: { backgroundColor: theme.color.bg.canvas },
      }}
    />
  );
}

type FormProps = {
  /** Los valores de partida: vacíos al crear, los del alimento al editar. */
  initial: FoodFormValues;
  /** El `id` del alimento que se edita; sin él se crea uno. */
  foodId?: string;
};

/** El formulario de un alimento propio: lo comparten el alta y la edición. */
function FoodForm({ initial, foodId }: FormProps) {
  const { t } = useTranslation(['library']);
  const router = useRouter();
  const { showError } = useToast();
  const save = useSaveFood(foodId);
  const { control, handleSubmit } = useForm<FoodFormValues>({
    resolver: zodResolver(foodFormSchema),
    defaultValues: initial,
  });

  const submit = handleSubmit((values) => {
    const input = toFoodInput(values);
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

  const numeric = { inputMode: 'decimal', autoCapitalize: 'none', autoCorrect: false } as const;
  return (
    <Screen density="pro">
      <Text tone="secondary">{t('library:form.intro')}</Text>
      <Field
        control={control}
        name="name"
        testID="food-name"
        label={t('library:form.fields.name')}
        autoCapitalize="sentences"
        maxLength={FOOD_NAME_MAX_LENGTH}
      />
      <Field
        control={control}
        name="brand"
        testID="food-brand"
        label={t('library:form.fields.brand')}
        autoCapitalize="words"
        maxLength={FOOD_BRAND_MAX_LENGTH}
      />
      <Field
        control={control}
        name="kcal"
        testID="food-kcal"
        label={t('library:form.fields.kcal')}
        {...numeric}
      />
      <Field
        control={control}
        name="proteinG"
        testID="food-protein"
        label={t('library:form.fields.proteinG')}
        {...numeric}
      />
      <Field
        control={control}
        name="carbsG"
        testID="food-carbs"
        label={t('library:form.fields.carbsG')}
        {...numeric}
      />
      <Field
        control={control}
        name="fatG"
        testID="food-fat"
        label={t('library:form.fields.fatG')}
        {...numeric}
      />
      <Field
        control={control}
        name="fiberG"
        testID="food-fiber"
        label={t('library:form.fields.fiberG')}
        helper={t('library:form.fiberHint')}
        {...numeric}
      />
      <Button
        label={foodId === undefined ? t('library:form.save') : t('library:form.saveChanges')}
        onPress={() => void submit()}
        loading={save.isPending}
        fullWidth
      />
    </Screen>
  );
}

/** Alta de un alimento propio (T4.3). */
export function NewFoodScreen() {
  const { t } = useTranslation(['library']);
  return (
    <>
      <FormHeader title={t('library:form.newTitle')} />
      <FoodForm initial={EMPTY_FOOD_FORM} />
    </>
  );
}

/** Un mensaje de estado de la pantalla de edición, con «Reintentar» si hay algo que repetir. */
function EditStatus({ message, onRetry }: { message: string; onRetry?: () => void }) {
  const { t } = useTranslation(['library']);
  return (
    <Screen density="pro">
      <Box gap={3}>
        <Text tone="danger" accessibilityRole="alert" accessibilityLiveRegion="polite">
          {message}
        </Text>
        {onRetry === undefined ? null : (
          <Button variant="secondary" label={t('library:form.retry')} onPress={onRetry} />
        )}
      </Box>
    </Screen>
  );
}

/** Edición de un alimento propio (T4.3): carga la ficha por el `id` de la ruta y enseña el formulario con sus valores. */
export function EditFoodScreen() {
  const { t } = useTranslation(['library', 'errors']);
  const theme = useTheme();
  const params = useLocalSearchParams<{ id: string }>();
  const id = Array.isArray(params.id) ? (params.id[0] ?? '') : params.id;
  const food = useFood(id);

  const header = <FormHeader title={t('library:form.editTitle')} />;

  if (food.data === undefined) {
    const failure: AppErrorCode | null = food.isError
      ? mapSupabaseError(food.error).code
      : isWaitingForNetwork(food)
        ? 'network'
        : null;
    if (failure !== null) {
      return (
        <>
          {header}
          <EditStatus
            message={t(`errors:${failure}`)}
            onRetry={() => {
              void food.refetch();
            }}
          />
        </>
      );
    }
    return (
      <>
        {header}
        <Screen density="pro">
          <Box row align="center" gap={3}>
            <ActivityIndicator color={theme.color.brand.primary} />
            <Text tone="secondary" accessibilityLiveRegion="polite">
              {t('library:form.loading')}
            </Text>
          </Box>
        </Screen>
      </>
    );
  }
  if (food.data === null) {
    return (
      <>
        {header}
        <EditStatus message={t('library:form.notFound')} />
      </>
    );
  }
  if (!food.data.isOwn) {
    return (
      <>
        {header}
        <EditStatus message={t('library:form.catalogReadonly')} />
      </>
    );
  }
  return (
    <>
      {header}
      <FoodForm key={food.data.id} initial={foodToFormValues(food.data)} foodId={food.data.id} />
    </>
  );
}
