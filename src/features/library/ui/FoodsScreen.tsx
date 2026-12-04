import { useRouter } from 'expo-router';
import type { ReactNode } from 'react';

import { useTranslation } from '@/core/i18n';
import { Button, Text } from '@/ui/primitives';

import { FoodSearchList } from './FoodSearchList';

type Props = {
  /** El selector de sección de la Biblioteca (T4.5); sin él, la pantalla enseña su propio título. */
  switcher?: ReactNode;
};

/**
 * Los alimentos del profesional (T4.2): el catálogo y los suyos, con la búsqueda de `FoodSearchList`. «Nuevo alimento» crea uno
 * propio y tocar un alimento propio lo edita (T4.3, ADR 0030); los del catálogo no se editan. El catálogo llega con T4.4: hasta
 * entonces la lista solo tiene lo que cree el profesional.
 */
export function FoodsScreen({ switcher }: Props) {
  const { t } = useTranslation(['library']);
  const router = useRouter();
  return (
    <FoodSearchList
      top={
        <>
          {switcher ?? <Text variant="heading">{t('library:foods.title')}</Text>}
          <Button
            label={t('library:foods.new')}
            onPress={() => {
              router.push('/professional/food/new');
            }}
            fullWidth
          />
        </>
      }
      rowAction={(food) =>
        food.isOwn
          ? {
              hint: t('library:foods.editHint'),
              onPress: () => {
                router.push(`/professional/food/${food.id}`);
              },
            }
          : undefined
      }
    />
  );
}
