import { useState, type ReactNode } from 'react';
import { Pressable, View } from 'react-native';

import { createStyles } from '../theme';
import { Text } from './Text';

const useStyles = createStyles((theme) => ({
  track: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    padding: theme.space[1],
    borderRadius: theme.radius.xl,
    backgroundColor: theme.color.bg.subtle,
  },
  // Cada una pide lo que mide su texto y se reparten lo que sobra: con la letra grande, las que no caben pasan a otra línea.
  segment: {
    flexGrow: 1,
    minHeight: theme.size.touchTarget.min,
    paddingHorizontal: theme.space[2],
    borderRadius: theme.radius.xl,
    borderWidth: theme.borderWidth.default,
    borderColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
  },
  // El borde que se ve (3:1) es lo que la distingue: el tono de la superficie, solo, no llega.
  selected: {
    backgroundColor: theme.color.bg.surface,
    borderColor: theme.color.border.default,
    ...theme.elevation[1],
  },
  pressed: { opacity: theme.opacity.pressed },
  focused: { borderColor: theme.color.border.focus },
}));

export type SegmentedControlProps = {
  /** Qué se elige, para el lector de pantalla. */
  accessibilityLabel: string;
  /** Un `Segment` por sección. */
  children: ReactNode;
  testID?: string;
};

/** Las secciones de una pantalla en un solo control (ADR 0108). */
export function SegmentedControl({ accessibilityLabel, children, testID }: SegmentedControlProps) {
  const styles = useStyles();
  return (
    <View
      testID={testID}
      accessibilityRole="tablist"
      accessibilityLabel={accessibilityLabel}
      style={styles.track}
    >
      {children}
    </View>
  );
}

export type SegmentProps = {
  label: string;
  selected: boolean;
  onPress: () => void;
  testID?: string;
};

/** Una sección de un `SegmentedControl`: la elegida va en relieve y lo dice como estado. */
export function Segment({ label, selected, onPress, testID }: SegmentProps) {
  const styles = useStyles();
  const [focused, setFocused] = useState(false);
  return (
    <Pressable
      testID={testID}
      accessibilityRole="tab"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      onPress={onPress}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={({ pressed }) => [
        styles.segment,
        selected ? styles.selected : undefined,
        pressed ? styles.pressed : undefined,
        focused ? styles.focused : undefined,
      ]}
    >
      <Text variant="secondary" tone={selected ? 'primary' : 'secondary'}>
        {label}
      </Text>
    </Pressable>
  );
}
