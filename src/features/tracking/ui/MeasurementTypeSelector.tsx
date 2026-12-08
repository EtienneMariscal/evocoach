import { useTranslation } from '@/core/i18n';
import { Box, Button } from '@/ui/primitives';

import { MEASUREMENT_TYPES, type MeasurementType } from '../domain/measurements';
import { useMeasurementText } from './measurement-text';

/** Un botón por tipo: el del tipo que se ve va relleno y además dice «seleccionada» (el estado no va solo por color). */
export function MeasurementTypeSelector({
  selected,
  onChange,
}: {
  selected: MeasurementType;
  onChange: (type: MeasurementType) => void;
}) {
  const { t } = useTranslation(['tracking']);
  const text = useMeasurementText();
  return (
    <Box row wrap gap={2}>
      {MEASUREMENT_TYPES.map((type) => {
        const isSelected = type === selected;
        const name = text.names[type];
        return (
          <Button
            key={type}
            testID={`measurement-type-${type}`}
            variant={isSelected ? 'primary' : 'secondary'}
            label={name}
            accessibilityLabel={
              isSelected ? t('tracking:measurements.typeSelected', { name }) : name
            }
            onPress={() => {
              onChange(type);
            }}
          />
        );
      })}
    </Box>
  );
}
