import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { createStyles } from '../theme';
import { Icon } from './Icon';
import { Text } from './Text';

export type ChipProps = {
  label: string;
  selected: boolean;
  /** Se llama al pulsarlo. Pulsar el que ya está elegido no lo quita: en un grupo siempre hay uno. */
  onSelect: () => void;
  /** Solo si el nombre para el lector de pantalla tiene que ser distinto del texto visible. */
  accessibilityLabel?: string;
  testID?: string;
};

const useStyles = createStyles((theme) => ({
  // Lo que se toca mide 48 dp aunque el dibujo sea más bajo.
  target: {
    minHeight: theme.size.touchTarget.min,
    minWidth: theme.size.touchTarget.min,
    maxWidth: '100%',
    justifyContent: 'center',
  },
  chip: {
    minHeight: theme.size.chip,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.space[1],
    paddingHorizontal: theme.space[3],
    paddingVertical: theme.space[1],
    borderRadius: theme.radius.sm,
    borderWidth: theme.borderWidth.default,
    borderColor: theme.color.border.default,
  },
  selected: { backgroundColor: theme.color.bg.subtle, borderColor: theme.color.text.primary },
  focused: { borderColor: theme.color.border.focus },
  pressed: { opacity: theme.opacity.pressed },
  text: { flexShrink: 1 },
}));

/**
 * Una opción corta de un grupo en línea del que solo se elige una: un filtro (ADR 0106). Va dentro de un contenedor con
 * `accessibilityRole="radiogroup"`. La elegida lleva un visto, no solo otro color, y se anuncia con `accessibilityState.checked`.
 */
export function Chip({ label, selected, onSelect, accessibilityLabel, testID }: ChipProps) {
  const styles = useStyles();
  const [focused, setFocused] = useState(false);
  return (
    <Pressable
      testID={testID}
      accessibilityRole="radio"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ checked: selected }}
      onPress={onSelect}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={({ pressed }) => [styles.target, pressed ? styles.pressed : undefined]}
    >
      <View
        style={[
          styles.chip,
          selected ? styles.selected : undefined,
          focused ? styles.focused : undefined,
        ]}
      >
        {selected ? <Icon name="check" size="sm" tone="primary" /> : null}
        <View style={styles.text}>
          <Text variant="secondary" tone={selected ? 'primary' : 'secondary'}>
            {label}
          </Text>
        </View>
      </View>
    </Pressable>
  );
}
