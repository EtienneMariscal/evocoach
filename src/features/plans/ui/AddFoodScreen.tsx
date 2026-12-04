import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState, type ComponentType } from 'react';

import { useTranslation } from '@/core/i18n';
import { formatDecimal } from '@/core/utils/format-number';
import { useToast } from '@/features/feedback';
import { Box, Screen, StackHeader, Text } from '@/ui/primitives';

import { DEFAULT_QUANTITY_FORM, type PickedFood } from '../domain/item-form';
import { useAddItem } from '../hooks/use-plan-structure';
import { QuantityForm } from './QuantityForm';

/**
 * El selector de alimentos que pone la ruta (`FoodPicker` de `features/library`): `plans` no importa de `library` porque la
 * Biblioteca ya importa de `plans` (sus plantillas) y sería un ciclo. Quien lo pone es `src/app` (ADR 0036).
 */
export type FoodPickerComponent = ComponentType<{ onSelect: (food: PickedFood) => void }>;

const firstParam = (value: string | string[] | undefined): string =>
  Array.isArray(value) ? (value[0] ?? '') : (value ?? '');

/**
 * Añadir un alimento a una comida (T4.9, ADR 0036), en dos pasos en la misma pantalla: elegir el alimento con el selector y
 * decir cuántos gramos (con los macros de esa cantidad a la vista mientras se escribe). Al guardar vuelve al plan, que se
 * relee: los totales salen de lo que copió la base de datos. La comida llega por la ruta (`?meal=`).
 */
export function AddFoodScreen({ picker: Picker }: { picker: FoodPickerComponent }) {
  const { t } = useTranslation(['plans']);
  const router = useRouter();
  const { showError } = useToast();
  const params = useLocalSearchParams<{ id: string; meal: string }>();
  const planId = firstParam(params.id);
  const mealId = firstParam(params.meal);
  const addItem = useAddItem(planId);
  const [food, setFood] = useState<PickedFood | null>(null);

  const header = <StackHeader title={t('plans:builder.items.addTitle')} />;

  if (food === null) {
    return (
      <>
        {header}
        <Picker onSelect={setFood} />
      </>
    );
  }

  const save = (quantityG: number) => {
    addItem.mutate(
      { mealId, foodId: food.id, quantityG },
      {
        onSuccess: () => {
          router.back();
        },
        onError: (error) => {
          showError(error, {
            onRetry: () => {
              save(quantityG);
            },
          });
        },
      },
    );
  };

  const per100g = t('plans:builder.items.per100g', {
    kcal: formatDecimal(food.kcal, 0),
    protein: formatDecimal(food.proteinG, 1),
    carbs: formatDecimal(food.carbsG, 1),
    fat: formatDecimal(food.fatG, 1),
  });
  return (
    <>
      {header}
      <Screen density="pro">
        <Box gap={1} testID="picked-food">
          <Text variant="heading">{food.name}</Text>
          {food.brand === null ? null : <Text tone="secondary">{food.brand}</Text>}
          <Text variant="secondary" tone="secondary">
            {per100g}
          </Text>
        </Box>
        <QuantityForm
          initial={DEFAULT_QUANTITY_FORM}
          per100g={food}
          submitLabel={t('plans:builder.items.add')}
          submitAccessibilityLabel={t('plans:builder.items.addNamed', { food: food.name })}
          pending={addItem.isPending}
          onSubmit={save}
          cancelLabel={t('plans:builder.items.chooseAnother')}
          onCancel={() => {
            setFood(null);
          }}
        />
      </Screen>
    </>
  );
}
