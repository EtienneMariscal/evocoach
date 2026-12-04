import { useState } from 'react';

import { useTranslation } from '@/core/i18n';
import { formatDecimal } from '@/core/utils/format-number';
import { useToast } from '@/features/feedback';
import { Box, Button, Text } from '@/ui/primitives';

import { quantityToText } from '../domain/item-form';
import type { DietItem } from '../domain/plan-structure';
import { isStaleEdit } from '../domain/stale-edit';
import { useRemoveItem, useUpdateItemQuantity } from '../hooks/use-plan-structure';
import { QuantityForm } from './QuantityForm';

type ItemRowProps = {
  planId: string;
  item: DietItem;
  /** El plan admite cambios (no está archivado): sin esto el alimento solo se lee. */
  editable: boolean;
};

/**
 * Un alimento de una comida: su nombre, la cantidad y sus kcal (la copia que guardó la base de datos), y, si el plan se puede
 * editar, «Cambiar cantidad» (el trigger recalcula los macros al guardar) y «Quitar». Un alimento que se borró del catálogo
 * conserva su copia pero ya no admite cambiar la cantidad (migración 005): solo se puede quitar.
 */
export function ItemRow({ planId, item, editable }: ItemRowProps) {
  const { t } = useTranslation(['plans']);
  const { showError } = useToast();
  const [editing, setEditing] = useState(false);
  const updateQuantity = useUpdateItemQuantity(planId);
  const removeItem = useRemoveItem(planId);

  const remove = () => {
    removeItem.mutate(
      { itemId: item.id },
      {
        onError: (error) => {
          showError(error, { onRetry: remove });
        },
      },
    );
  };

  const save = (quantityG: number) => {
    updateQuantity.mutate(
      { itemId: item.id, quantityG, updatedAt: item.updatedAt },
      {
        onSuccess: () => {
          setEditing(false);
        },
        onError: (error) => {
          // Otro cambió el alimento antes (T4.14): se cierra el formulario para ver lo que hay ahora.
          if (isStaleEdit(error)) {
            setEditing(false);
          }
          showError(error, {
            onRetry: () => {
              save(quantityG);
            },
          });
        },
      },
    );
  };

  return (
    <Box testID={`item-${item.id}`} gap={1}>
      <Text>{item.foodName}</Text>
      <Text variant="secondary" tone="secondary">
        {t('plans:builder.items.row', {
          quantity: formatDecimal(item.quantityG, 2),
          kcal: formatDecimal(item.kcal, 0),
        })}
      </Text>
      {!editable ? null : editing ? (
        <QuantityForm
          testID={`edit-item-${item.id}`}
          initial={{ quantity: quantityToText(item.quantityG) }}
          submitLabel={t('plans:builder.items.saveQuantity')}
          submitAccessibilityLabel={t('plans:builder.items.saveQuantityFor', {
            food: item.foodName,
          })}
          pending={updateQuantity.isPending}
          onSubmit={save}
          cancelLabel={t('plans:builder.items.cancel')}
          onCancel={() => {
            setEditing(false);
          }}
        />
      ) : (
        <Box row wrap gap={2}>
          {item.foodId === null ? null : (
            <Button
              testID={`change-item-${item.id}`}
              variant="secondary"
              label={t('plans:builder.items.change')}
              accessibilityLabel={t('plans:builder.items.changeFor', { food: item.foodName })}
              onPress={() => {
                setEditing(true);
              }}
            />
          )}
          <Button
            testID={`remove-item-${item.id}`}
            variant="secondary"
            label={t('plans:builder.items.remove')}
            accessibilityLabel={t('plans:builder.items.removeFor', { food: item.foodName })}
            onPress={remove}
            loading={removeItem.isPending}
          />
        </Box>
      )}
    </Box>
  );
}
