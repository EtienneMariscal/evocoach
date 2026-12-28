import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { createStyles, useTheme } from '../theme';
import { useControlBox } from './control-box';
import { Text } from './Text';

export type CheckboxProps = {
  /** El texto de la casilla. También es su nombre para el lector de pantalla. */
  label: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  /** Explicación bajo el texto; se lee como pista de la casilla. */
  description?: string;
  disabled?: boolean;
  /** Solo si la pista tiene que ser distinta de `description`. */
  accessibilityHint?: string;
  testID?: string;
};

const CHECK_MARK = '✓';

const useStyles = createStyles((theme) => ({
  row: {
    minHeight: theme.size.touchTarget.min,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: theme.space[3],
    paddingVertical: theme.space[2],
  },
  box: {
    borderRadius: theme.radius.sm,
    borderWidth: theme.borderWidth.strong,
    borderColor: theme.color.border.default,
    backgroundColor: theme.color.bg.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  boxChecked: {
    backgroundColor: theme.color.brand.primary,
    borderColor: theme.color.brand.primary,
  },
  boxFocused: { borderColor: theme.color.border.focus },
  text: { flex: 1, gap: theme.space[1] },
  pressed: { opacity: theme.opacity.pressed },
  disabled: { opacity: theme.opacity.disabled },
}));

/**
 * Casilla de verificación con texto. El estado marcado se ve por el relleno Y por la marca (nunca solo por color) y se anuncia
 * con `accessibilityState.checked`. Toda la fila es el objetivo táctil (≥ 48 dp).
 */
export function Checkbox({
  label,
  checked,
  onCheckedChange,
  description,
  disabled = false,
  accessibilityHint,
  testID,
}: CheckboxProps) {
  const styles = useStyles();
  const theme = useTheme();
  const control = useControlBox();
  const [focused, setFocused] = useState(false);

  return (
    <Pressable
      testID={testID}
      accessibilityRole="checkbox"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint ?? description}
      accessibilityState={{ checked, disabled }}
      disabled={disabled}
      onPress={() => {
        onCheckedChange(!checked);
      }}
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
        testID={testID === undefined ? undefined : `${testID}-box`}
        style={[
          styles.box,
          control.box,
          checked ? styles.boxChecked : undefined,
          focused ? styles.boxFocused : undefined,
        ]}
      >
        {checked ? (
          <Text
            variant="bodyStrong"
            tone="onBrand"
            maxFontSizeMultiplier={theme.maxFixedScale.control}
          >
            {CHECK_MARK}
          </Text>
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
