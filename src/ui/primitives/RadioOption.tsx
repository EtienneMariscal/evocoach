import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { createStyles } from '../theme';
import { useControlBox } from './control-box';
import { Text } from './Text';

export type RadioOptionProps = {
  /** El texto de la opción. También es su nombre para el lector de pantalla. */
  label: string;
  selected: boolean;
  /** Se llama al pulsarla. Pulsar la que ya está elegida no la quita: en un grupo siempre hay una. */
  onSelect: () => void;
  /** Explicación bajo el texto; se lee como pista de la opción. */
  description?: string;
  disabled?: boolean;
  /** Solo si la pista tiene que ser distinta de `description`. */
  accessibilityHint?: string;
  testID?: string;
};

const useStyles = createStyles((theme) => ({
  row: {
    minHeight: theme.size.touchTarget.min,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: theme.space[3],
    paddingVertical: theme.space[2],
  },
  circle: {
    borderRadius: theme.radius.full,
    borderWidth: theme.borderWidth.strong,
    borderColor: theme.color.border.default,
    backgroundColor: theme.color.bg.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  circleSelected: { borderColor: theme.color.brand.primary },
  circleFocused: { borderColor: theme.color.border.focus },
  dot: {
    borderRadius: theme.radius.full,
    backgroundColor: theme.color.brand.primary,
  },
  text: { flex: 1, gap: theme.space[1] },
  pressed: { opacity: theme.opacity.pressed },
  disabled: { opacity: theme.opacity.disabled },
}));

/**
 * Una opción de un grupo de las que solo se elige una (un tema, un idioma). Se agrupan dentro de un contenedor con
 * `accessibilityRole="radiogroup"`. La elegida se ve por el punto Y por el borde (nunca solo por color) y se anuncia con
 * `accessibilityState.checked`. Toda la fila es el objetivo táctil (≥ 48 dp).
 */
export function RadioOption({
  label,
  selected,
  onSelect,
  description,
  disabled = false,
  accessibilityHint,
  testID,
}: RadioOptionProps) {
  const styles = useStyles();
  const control = useControlBox();
  const [focused, setFocused] = useState(false);

  return (
    <Pressable
      testID={testID}
      accessibilityRole="radio"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint ?? description}
      accessibilityState={{ checked: selected, disabled }}
      disabled={disabled}
      onPress={onSelect}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={({ pressed }) => [
        styles.row,
        pressed ? styles.pressed : undefined,
        disabled ? styles.disabled : undefined,
      ]}
    >
      <View
        importantForAccessibility="no-hide-descendants"
        accessibilityElementsHidden
        testID={testID === undefined ? undefined : `${testID}-circle`}
        style={[
          styles.circle,
          control.box,
          selected ? styles.circleSelected : undefined,
          focused ? styles.circleFocused : undefined,
        ]}
      >
        {selected ? (
          <View
            testID={testID === undefined ? undefined : `${testID}-dot`}
            style={[styles.dot, control.dot]}
          />
        ) : null}
      </View>
      <View style={styles.text}>
        <Text variant="body">{label}</Text>
        {description !== undefined ? (
          <Text variant="secondary" tone="secondary">
            {description}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}
