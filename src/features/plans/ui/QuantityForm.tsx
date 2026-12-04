import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm, useWatch } from 'react-hook-form';

import { useTranslation } from '@/core/i18n';
import { formatDecimal } from '@/core/utils/format-number';
import { Box, Button, Input } from '@/ui/primitives';

import {
  isQuantityFormErrorCode,
  quantityFormSchema,
  toQuantityG,
  type QuantityFormValues,
} from '../domain/item-form';
import { itemMacros, type FoodPer100g } from '../domain/nutrition';
import { MacroLine } from './MacroLine';

type Props = {
  /** El valor con el que empieza el campo (`100` al añadir, la cantidad actual al editar). */
  initial: QuantityFormValues;
  /** El texto del botón principal y el nombre que oye el lector de pantalla (dice a qué alimento afecta). */
  submitLabel: string;
  submitAccessibilityLabel?: string;
  pending: boolean;
  onSubmit: (quantityG: number) => void;
  cancelLabel: string;
  onCancel: () => void;
  /** Con los macros por 100 g del alimento, enseña en vivo los de la cantidad escrita (la misma cuenta que el trigger). */
  per100g?: FoodPer100g;
  testID?: string;
};

/**
 * El campo de cantidad en gramos (coma o punto) con su botón. Con `per100g` enseña los macros de la cantidad MIENTRAS se escribe:
 * `itemMacros` hace la misma cuenta que el trigger `snapshot_diet_item`, así que lo que se ve es lo que luego guarda la base de
 * datos (T4.1, T4.9).
 */
export function QuantityForm({
  initial,
  submitLabel,
  submitAccessibilityLabel,
  pending,
  onSubmit,
  cancelLabel,
  onCancel,
  per100g,
  testID,
}: Props) {
  const { t } = useTranslation(['plans']);
  const { control, handleSubmit } = useForm<QuantityFormValues>({
    resolver: zodResolver(quantityFormSchema),
    defaultValues: initial,
  });
  const typed = useWatch({ control, name: 'quantity' });
  const quantityG = toQuantityG({ quantity: typed });
  const preview =
    per100g === undefined || quantityG === null ? null : itemMacros(per100g, quantityG);

  const submit = handleSubmit((values) => {
    const value = toQuantityG(values);
    if (value !== null) {
      onSubmit(value);
    }
  });

  return (
    <Box gap={3} testID={testID}>
      <Controller
        control={control}
        name="quantity"
        render={({ field, fieldState }) => {
          const code = fieldState.error?.message;
          return (
            <Input
              testID="item-quantity"
              label={t('plans:builder.items.quantityLabel')}
              helper={t('plans:builder.items.quantityHint')}
              value={field.value}
              onChangeText={field.onChange}
              inputMode="decimal"
              error={
                isQuantityFormErrorCode(code) ? t(`plans:builder.validation.${code}`) : undefined
              }
            />
          );
        }}
      />
      {preview === null || quantityG === null ? null : (
        <MacroLine
          testID="item-preview"
          label={t('plans:builder.items.preview', { quantity: formatDecimal(quantityG, 2) })}
          macros={preview}
        />
      )}
      <Box row wrap gap={2}>
        <Button
          testID="item-save"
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
