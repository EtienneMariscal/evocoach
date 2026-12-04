import { useRouter } from 'expo-router';
import type { ReactNode } from 'react';

import { useTranslation } from '@/core/i18n';
import { Button, Text } from '@/ui/primitives';

import { ExerciseSearchList } from './ExerciseSearchList';

type Props = {
  /** El selector de sección de la Biblioteca; sin él, la pantalla enseña su propio título. */
  switcher?: ReactNode;
};

/**
 * Los ejercicios del profesional (T4.5): el catálogo y los suyos, con la búsqueda de `ExerciseSearchList`. Mismo diseño que los
 * alimentos: «Nuevo ejercicio» crea uno propio y tocar un ejercicio propio lo edita; los del catálogo no se editan.
 */
export function ExercisesScreen({ switcher }: Props) {
  const { t } = useTranslation(['library']);
  const router = useRouter();
  return (
    <ExerciseSearchList
      top={
        <>
          {switcher ?? <Text variant="heading">{t('library:exercises.title')}</Text>}
          <Button
            label={t('library:exercises.new')}
            onPress={() => {
              router.push('/professional/exercise/new');
            }}
            fullWidth
          />
        </>
      }
      rowAction={(exercise) =>
        exercise.isOwn
          ? {
              hint: t('library:exercises.editHint'),
              onPress: () => {
                router.push(`/professional/exercise/${exercise.id}`);
              },
            }
          : undefined
      }
    />
  );
}
