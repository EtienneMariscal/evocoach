import { useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable } from 'react-native';

import { createStyles, useTheme } from '../theme';

export type CellButtonProps = {
  /** Su nombre para el lector de pantalla: incluye el texto que se vea dentro. */
  label: string;
  onPress: () => void;
  /** `plain` (solo su contenido), `outline` (una casilla vacía) o `filled` (una casilla marcada). */
  variant?: 'plain' | 'outline' | 'filled';
  /** `large` (56) para lo que se pulsa con prisa o varias veces seguidas. */
  size?: 'normal' | 'large';
  disabled?: boolean;
  /** Mientras carga no se puede volver a pulsar y el lector de pantalla anuncia «ocupado». */
  loading?: boolean;
  /** Que el lector de pantalla diga su nombre cuando cambie, sin ir a buscarlo. */
  announce?: boolean;
  /** Un icono o un texto corto. */
  children: ReactNode;
  testID?: string;
};

const useStyles = createStyles((theme) => ({
  base: {
    minWidth: theme.size.touchTarget.min,
    minHeight: theme.size.touchTarget.min,
    borderRadius: theme.radius.lg,
    borderWidth: theme.borderWidth.default,
    borderColor: 'transparent',
    justifyContent: 'center',
  },
  large: { minWidth: theme.size.touchTarget.workout, minHeight: theme.size.touchTarget.workout },
  disabled: { opacity: theme.opacity.disabled },
  plain: {},
  outline: { alignItems: 'center', borderColor: theme.color.border.default },
  filled: {
    alignItems: 'center',
    backgroundColor: theme.color.brand.primary,
    borderColor: theme.color.brand.primary,
  },
  pressed: { opacity: theme.opacity.pressed },
  focused: { borderColor: theme.color.border.focus, borderWidth: theme.borderWidth.strong },
}));

/** Un control en la celda de una tabla (ADR 0109), donde no cabe un `Button` con su texto: mide lo mínimo de un objetivo táctil. */
export function CellButton({
  label,
  onPress,
  variant = 'plain',
  size = 'normal',
  disabled = false,
  loading = false,
  announce = false,
  children,
  testID,
}: CellButtonProps) {
  const styles = useStyles();
  const { brand } = useTheme().color;
  const [focused, setFocused] = useState(false);
  const inactive = disabled || loading;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityLiveRegion={announce ? 'polite' : undefined}
      accessibilityState={{ disabled: inactive, busy: loading }}
      disabled={inactive}
      onPress={onPress}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={({ pressed }) => [
        styles.base,
        styles[variant],
        size === 'large' ? styles.large : undefined,
        disabled ? styles.disabled : undefined,
        pressed ? styles.pressed : undefined,
        focused ? styles.focused : undefined,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={variant === 'filled' ? brand.onPrimary : brand.primary} />
      ) : (
        children
      )}
    </Pressable>
  );
}
