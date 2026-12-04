import { useTranslation } from '@/core/i18n';
import { Text } from '@/ui/primitives';

import type { Exercise } from '../domain/exercise';
import { ExerciseSearchList } from './ExerciseSearchList';

type Props = {
  /** El ejercicio que la persona ha tocado. */
  onSelect: (exercise: Exercise) => void;
};

/**
 * El selector de ejercicios del constructor de rutinas (T4.12, ADR 0039): la misma lista con su buscador que la Biblioteca, donde
 * tocar un ejercicio (del catálogo o propio) lo elige. Lo une al constructor la ruta, no `plans` (ver ADR 0036 y 0039).
 */
export function ExercisePicker({ onSelect }: Props) {
  const { t } = useTranslation(['library']);
  return (
    <ExerciseSearchList
      top={<Text variant="heading">{t('library:exercises.pickerTitle')}</Text>}
      rowAction={(exercise) => ({
        hint: t('library:exercises.pickHint'),
        onPress: () => {
          onSelect(exercise);
        },
      })}
    />
  );
}
