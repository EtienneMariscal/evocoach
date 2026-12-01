import { useState } from 'react';
import { ActivityIndicator, Pressable } from 'react-native';

import { createStyles, useTheme } from '../theme';
import { Text, type TextTone } from './Text';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';

export type ButtonProps = {
  /** El texto del botón. También es su nombre para el lector de pantalla, salvo que se pase `accessibilityLabel`. */
  label: string;
  onPress: () => void;
  variant?: ButtonVariant;
  disabled?: boolean;
  /** Mientras carga no se puede volver a pulsar y el lector de pantalla anuncia «ocupado». */
  loading?: boolean;
  /** Ocupa todo el ancho disponible. */
  fullWidth?: boolean;
  /** Qué ocurre al pulsarlo, si no se deduce del nombre. */
  accessibilityHint?: string;
  /** Solo si el nombre para el lector de pantalla tiene que ser distinto del texto visible. */
  accessibilityLabel?: string;
  testID?: string;
};

const useStyles = createStyles((theme) => ({
  base: {
    minHeight: theme.size.touchTarget.min,
    minWidth: theme.size.touchTarget.min,
    paddingHorizontal: theme.space[4],
    paddingVertical: theme.space[2],
    borderRadius: theme.radius.md,
    borderWidth: theme.borderWidth.default,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.space[2],
  },
  fullWidth: { alignSelf: 'stretch' },
  primary: { backgroundColor: theme.color.brand.primary, borderColor: theme.color.brand.primary },
  secondary: { backgroundColor: theme.color.bg.surface, borderColor: theme.color.border.default },
  ghost: { backgroundColor: 'transparent', borderColor: 'transparent' },
  danger: {
    backgroundColor: theme.color.feedback.danger,
    borderColor: theme.color.feedback.danger,
  },
  focused: { borderColor: theme.color.border.focus, borderWidth: theme.borderWidth.strong },
  pressed: { opacity: theme.opacity.pressed },
  disabled: { opacity: theme.opacity.disabled },
}));

/** El texto de un relleno lleva el color de contenido de ese relleno (`on…`), no un tono de texto normal. */
const LABEL_TONE: Record<ButtonVariant, TextTone> = {
  primary: 'onBrand',
  secondary: 'primary',
  ghost: 'brand',
  danger: 'onDanger',
};

export function Button({
  label,
  onPress,
  variant = 'primary',
  disabled = false,
  loading = false,
  fullWidth = false,
  accessibilityHint,
  accessibilityLabel,
  testID,
}: ButtonProps) {
  const styles = useStyles();
  const theme = useTheme();
  const [focused, setFocused] = useState(false);
  const inactive = disabled || loading;
  const spinnerColor = {
    primary: theme.color.brand.onPrimary,
    secondary: theme.color.brand.primary,
    ghost: theme.color.brand.primary,
    danger: theme.color.feedback.onDanger,
  }[variant];

  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: inactive, busy: loading }}
      disabled={inactive}
      onPress={onPress}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={({ pressed }) => [
        styles.base,
        styles[variant],
        fullWidth ? styles.fullWidth : undefined,
        focused ? styles.focused : undefined,
        pressed ? styles.pressed : undefined,
        disabled ? styles.disabled : undefined,
      ]}
    >
      {loading ? <ActivityIndicator testID="button-spinner" color={spinnerColor} /> : null}
      <Text variant="bodyStrong" tone={LABEL_TONE[variant]}>
        {label}
      </Text>
    </Pressable>
  );
}
