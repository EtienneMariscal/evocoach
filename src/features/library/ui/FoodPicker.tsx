import { useTranslation } from '@/core/i18n';
import { Text } from '@/ui/primitives';

import type { Food } from '../domain/food';
import { FoodSearchList } from './FoodSearchList';

type Props = {
  /** El alimento que la persona ha tocado. */
  onSelect: (food: Food) => void;
};

/**
 * El selector de alimentos del constructor de dietas (T4.9, ADR 0036): la misma lista con su buscador que la Biblioteca, donde
 * tocar un alimento (del catálogo o propio) lo elige. Lo une al constructor la ruta, no `plans` (ver ADR 0036).
 */
export function FoodPicker({ onSelect }: Props) {
  const { t } = useTranslation(['library']);
  return (
    <FoodSearchList
      top={<Text variant="heading">{t('library:picker.title')}</Text>}
      rowAction={(food) => ({
        hint: t('library:foods.pickHint'),
        onPress: () => {
          onSelect(food);
        },
      })}
    />
  );
}
