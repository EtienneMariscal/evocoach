import type { ReactNode } from 'react';
import { Pressable } from 'react-native';

import { createStyles } from '../theme';
import { Box } from './Box';

type CardBase = {
  children: ReactNode;
  testID?: string;
};

/**
 * Una tarjeta es informativa (sin `onPress`) o es un botón entero. Si se puede pulsar, el nombre para el lector de pantalla
 * es OBLIGATORIO (lo exige el tipo): no se puede crear una tarjeta pulsable sin etiqueta.
 */
export type CardProps = CardBase &
  (
    | { onPress?: undefined; accessibilityLabel?: undefined; accessibilityHint?: undefined }
    | { onPress: () => void; accessibilityLabel: string; accessibilityHint?: string }
  );

const useStyles = createStyles((theme) => ({
  card: {
    backgroundColor: theme.color.bg.surface,
    borderRadius: theme.radius.md,
    padding: theme.space[4],
    gap: theme.space[2],
    borderWidth: theme.borderWidth.default,
    borderColor: theme.color.border.default,
    ...theme.elevation[1],
  },
  pressable: { minHeight: theme.size.touchTarget.min },
  pressed: { opacity: theme.opacity.pressed },
}));

export function Card({
  children,
  onPress,
  accessibilityLabel,
  accessibilityHint,
  testID,
}: CardProps) {
  const styles = useStyles();

  if (onPress === undefined) {
    return (
      <Box
        testID={testID}
        background="surface"
        radius="md"
        padding={4}
        gap={2}
        bordered
        elevation={1}
      >
        {children}
      </Box>
    );
  }
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      onPress={onPress}
      style={({ pressed }) => [styles.card, styles.pressable, pressed ? styles.pressed : undefined]}
    >
      {children}
    </Pressable>
  );
}
