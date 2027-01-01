import { View } from 'react-native';

import { useTranslation } from '@/core/i18n';
import { Box, Button, CellButton, Icon } from '@/ui/primitives';
import { createStyles } from '@/ui/theme';

import type { WorkoutExercise } from '../domain/routine';

type Props = {
  readonly exercises: readonly WorkoutExercise[];
  /** El ejercicio que se ve, desde 0. */
  readonly index: number;
  readonly onChange: (index: number) => void;
  /** Uno debajo del otro y con su texto, para la letra grande. */
  readonly stacked: boolean;
};

const useStyles = createStyles(() => ({ next: { flex: 1 } }));

/**
 * Pasar de ejercicio (ADR 0110): «Siguiente ejercicio» y, a su lado, volver al anterior. En el último no hay siguiente: lo que toca es
 * terminar, y su botón está al final de la pantalla.
 */
export function SessionNav({ exercises, index, onChange, stacked }: Props) {
  const { t } = useTranslation(['workouts']);
  const styles = useStyles();
  const previous = exercises[index - 1];
  const next = exercises[index + 1];
  const back =
    previous === undefined
      ? null
      : {
          testID: 'session-previous-exercise',
          name: t('workouts:session.previousFor', { name: previous.name }),
          onPress: () => {
            onChange(index - 1);
          },
        };
  const compact = !stacked && next !== undefined;
  return (
    <Box row={!stacked} gap={2}>
      {back !== null && compact ? (
        <CellButton testID={back.testID} label={back.name} onPress={back.onPress} variant="outline">
          <Icon name="left" tone="primary" />
        </CellButton>
      ) : null}
      {next === undefined ? null : (
        <View style={stacked ? undefined : styles.next}>
          <Button
            testID="session-next-exercise"
            label={t('workouts:session.next')}
            accessibilityLabel={t('workouts:session.nextFor', { name: next.name })}
            trailingIcon="right"
            onPress={() => {
              onChange(index + 1);
            }}
            fullWidth
          />
        </View>
      )}
      {back !== null && !compact ? (
        <View style={stacked ? undefined : styles.next}>
          <Button
            testID={back.testID}
            variant="secondary"
            icon="left"
            label={t('workouts:session.previous')}
            accessibilityLabel={back.name}
            onPress={back.onPress}
            fullWidth
          />
        </View>
      ) : null}
    </Box>
  );
}
