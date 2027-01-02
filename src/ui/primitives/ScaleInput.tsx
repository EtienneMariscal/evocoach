import { useState, type ReactNode } from 'react';
import { Pressable, View } from 'react-native';

import { createStyles } from '../theme';
import { Text } from './Text';

export type ScaleInputProps = {
  /** Qué se valora, para el lector de pantalla. */
  accessibilityLabel: string;
  /** Un `ScaleOption` por valor. */
  children: ReactNode;
};

export type ScaleOptionProps = {
  value: number;
  selected: boolean;
  /** Su nombre para el lector de pantalla: dice también la pregunta, porque un «7» suelto no dice de qué. */
  accessibilityLabel: string;
  onSelect: () => void;
  testID?: string;
};

const useStyles = createStyles((theme) => ({
  group: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.space[1] },
  // Cinco por fila y se reparten el ancho; si no caben a 48 dp, los que sobran pasan a otra fila.
  option: {
    flexGrow: 1,
    flexBasis: '18%',
    minWidth: theme.size.touchTarget.min,
    minHeight: theme.size.touchTarget.min,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: theme.radius.md,
    borderWidth: theme.borderWidth.default,
    borderColor: theme.color.border.default,
  },
  selected: { backgroundColor: theme.color.brand.primary, borderColor: theme.color.brand.primary },
  pressed: { opacity: theme.opacity.pressed },
  focused: { borderColor: theme.color.border.focus, borderWidth: theme.borderWidth.strong },
}));

/** Una escala de números en casillas del mismo ancho, de las que se elige una (ADR 0111). El valor elegido se enseña además en texto, fuera. */
export function ScaleInput({ accessibilityLabel, children }: ScaleInputProps) {
  const styles = useStyles();
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={accessibilityLabel}
      style={styles.group}
    >
      {children}
    </View>
  );
}

/** Un valor de una `ScaleInput`. */
export function ScaleOption({
  value,
  selected,
  accessibilityLabel,
  onSelect,
  testID,
}: ScaleOptionProps) {
  const styles = useStyles();
  const [focused, setFocused] = useState(false);
  return (
    <Pressable
      testID={testID}
      accessibilityRole="radio"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ checked: selected }}
      onPress={onSelect}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={({ pressed }) => [
        styles.option,
        selected ? styles.selected : undefined,
        pressed ? styles.pressed : undefined,
        focused ? styles.focused : undefined,
      ]}
    >
      <Text variant="bodyStrong" numeric tone={selected ? 'onBrand' : 'primary'}>
        {String(value)}
      </Text>
    </Pressable>
  );
}
