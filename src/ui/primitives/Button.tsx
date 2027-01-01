import { useState } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';

import { createStyles, useTheme } from '../theme';
import { Icon, type IconName } from './Icon';
import { Text, type TextTone } from './Text';

/**
 * `primary` (relleno de marca), `secondary` (contorno), `ghost` (el «terciario» del diseño: solo texto de marca) y `danger`
 * (relleno de error, para lo destructivo; el diseño no lo trae, usa los colores de estado).
 */
export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';

export type ButtonProps = {
  /** El texto del botón. También es su nombre para el lector de pantalla, salvo que se pase `accessibilityLabel`. */
  label: string;
  onPress: () => void;
  variant?: ButtonVariant;
  /** Icono delante del texto. Es decorativo: el texto ya lo dice. */
  icon?: IconName;
  /** Icono detrás del texto (hacia dónde lleva). También decorativo. */
  trailingIcon?: IconName;
  disabled?: boolean;
  /** Mientras carga no se puede volver a pulsar y el lector de pantalla anuncia «ocupado». */
  loading?: boolean;
  /** Ocupa todo el ancho disponible. */
  fullWidth?: boolean;
  /** Para un hueco que no puede crecer (una cabecera, un selector fijo, una foto): el texto se queda en una línea y la letra crece menos. */
  oneLine?: boolean;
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
    borderRadius: theme.radius.full,
    borderWidth: theme.borderWidth.default,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.space[2],
  },
  fullWidth: { alignSelf: 'stretch' },
  // Con un texto largo (o la letra grande) cede el texto, que salta de línea, y no se sale lo que lleva al lado.
  label: { flexShrink: 1 },
  primary: { backgroundColor: theme.color.brand.primary, borderColor: theme.color.brand.primary },
  secondary: { backgroundColor: 'transparent', borderColor: theme.color.border.subtle },
  ghost: { backgroundColor: 'transparent', borderColor: 'transparent' },
  danger: {
    backgroundColor: theme.color.feedback.danger,
    borderColor: theme.color.feedback.danger,
  },
  focused: { borderColor: theme.color.border.focus, borderWidth: theme.borderWidth.strong },
  // Diseño: un relleno pulsado se aclara (opacidad 85 %) y un contorno o texto se rellena con el tono sutil; los dos se
  // encogen un 2 %.
  pressedFill: { opacity: theme.opacity.pressed, transform: [{ scale: theme.scale.pressed }] },
  pressedOutline: {
    backgroundColor: theme.color.bg.subtle,
    transform: [{ scale: theme.scale.pressed }],
  },
  // Un relleno desactivado pasa al tono sutil con texto secundario; un contorno o texto, a opacidad reducida.
  disabledFill: { backgroundColor: theme.color.bg.subtle, borderColor: theme.color.bg.subtle },
  disabledOutline: { opacity: theme.opacity.disabled },
}));

/** El texto de un relleno lleva el color de contenido de ese relleno (`on…`), no un tono de texto normal. */
const LABEL_TONE: Record<ButtonVariant, TextTone> = {
  primary: 'onBrand',
  secondary: 'primary',
  ghost: 'brand',
  danger: 'onDanger',
};

const IS_FILL: Record<ButtonVariant, boolean> = {
  primary: true,
  secondary: false,
  ghost: false,
  danger: true,
};

export function Button({
  label,
  onPress,
  variant = 'primary',
  icon,
  trailingIcon,
  disabled = false,
  loading = false,
  fullWidth = false,
  oneLine = false,
  accessibilityHint,
  accessibilityLabel,
  testID,
}: ButtonProps) {
  const styles = useStyles();
  const theme = useTheme();
  const [focused, setFocused] = useState(false);
  const inactive = disabled || loading;
  const fill = IS_FILL[variant];
  const labelTone = disabled ? 'secondary' : LABEL_TONE[variant];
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
        pressed ? (fill ? styles.pressedFill : styles.pressedOutline) : undefined,
        disabled ? (fill ? styles.disabledFill : styles.disabledOutline) : undefined,
      ]}
    >
      {loading ? (
        <ActivityIndicator testID="button-spinner" color={spinnerColor} />
      ) : icon === undefined ? null : (
        <Icon name={icon} size="sm" tone={labelTone} />
      )}
      <View style={styles.label}>
        <Text
          variant="button"
          tone={labelTone}
          align="center"
          {...(oneLine
            ? {
                numberOfLines: 1,
                maxFontSizeMultiplier: theme.maxFixedScale.bar,
                // Si aun así no cabe, encoge hasta su tamaño normal antes de acortarse.
                adjustsFontSizeToFit: true,
                minimumFontScale: 1 / theme.maxFixedScale.bar,
              }
            : undefined)}
        >
          {label}
        </Text>
      </View>
      {trailingIcon === undefined ? null : <Icon name={trailingIcon} size="sm" tone={labelTone} />}
    </Pressable>
  );
}
