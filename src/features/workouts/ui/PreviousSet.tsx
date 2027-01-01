import { useTranslation } from '@/core/i18n';
import { formatDecimal } from '@/core/utils/format-number';
import { CellButton, Text } from '@/ui/primitives';

import type { PastSet } from '../domain/last-time';
import { useSetText } from './set-text';

type Props = {
  readonly set: PastSet;
  readonly setIndex: number;
  readonly exercise: { readonly id: string; readonly name: string };
  /** En la tabla no caben las palabras: la columna ya dice qué es. */
  readonly compact?: boolean;
  /** Con la serie ya guardada solo informa. */
  readonly disabled: boolean;
  readonly onUse: (set: PastSet) => void;
};

/** Lo que se hizo en esa serie la última vez. Pulsarlo lo escribe en los campos: nunca se rellenan solos (ADR 0054). */
export function PreviousSet({ set, setIndex, exercise, compact = false, disabled, onUse }: Props) {
  const { t } = useTranslation(['workouts']);
  const text = useSetText()(set);
  const line = t('workouts:session.set.previous.line', { set: text });
  const short =
    set.weightKg === null
      ? t('workouts:session.set.previous.bodyweight', { count: set.reps })
      : t('workouts:session.set.previous.loaded', {
          weight: formatDecimal(set.weightKg),
          reps: set.reps,
        });
  return (
    <CellButton
      testID={`set-previous-${exercise.id}-${setIndex}`}
      label={t('workouts:session.set.previous.useFor', {
        set: text,
        number: setIndex,
        name: exercise.name,
      })}
      disabled={disabled}
      onPress={() => {
        onUse(set);
      }}
    >
      <Text variant={compact ? 'caption' : 'secondary'} tone="secondary" numeric={compact}>
        {compact ? short : line}
      </Text>
    </CellButton>
  );
}
