import { useId, useState, type ReactNode } from 'react';
import { TextInput, View, type TextInputProps } from 'react-native';

import { createStyles, useTheme } from '../theme';
import { Text } from './Text';

export type InputProps = Pick<
  TextInputProps,
  | 'value'
  | 'onChangeText'
  | 'placeholder'
  | 'secureTextEntry'
  | 'keyboardType'
  | 'inputMode'
  | 'autoCapitalize'
  | 'autoComplete'
  | 'autoCorrect'
  | 'textContentType'
  | 'returnKeyType'
  | 'onSubmitEditing'
  | 'maxLength'
  | 'multiline'
  | 'testID'
> & {
  /**
   * Etiqueta SIEMPRE visible (no solo un marcador de posición, que desaparece al escribir). También es el nombre del campo
   * para el lector de pantalla.
   */
  label: string;
  /** Solo si el nombre para el lector de pantalla tiene que decir más que la etiqueta (de qué serie es la carga). Empieza por ella. */
  accessibilityLabel?: string;
  /** Texto de ayuda bajo el campo. */
  helper?: string;
  /** Mensaje de error: si lo hay, el campo se marca en rojo Y el mensaje se anuncia (no se confía solo en el color). */
  error?: string;
  disabled?: boolean;
  /**
   * En la celda de una tabla: solo el campo, centrado y con cifras tabulares. La etiqueta la pone la cabecera de la columna (y sigue siendo su nombre para el
   * lector de pantalla) y el mensaje de error lo escribe la fila, que tiene sitio.
   */
  cell?: boolean;
  /** Una cifra grande y centrada, el dato principal de la pantalla. */
  figure?: boolean;
  /** Un control pegado al campo por cada lado (`StepperInput`). */
  before?: ReactNode;
  after?: ReactNode;
};

const useStyles = createStyles((theme) => ({
  field: { gap: theme.space[1] },
  input: {
    ...theme.typography.body,
    minHeight: theme.size.touchTarget.min,
    paddingHorizontal: theme.space[3],
    paddingVertical: theme.space[2],
    borderRadius: theme.radius.md,
    borderWidth: theme.borderWidth.default,
    // Relleno sutil dentro de la tarjeta (diseño) y borde que SÍ se ve (3:1): sin él un campo vacío no se distingue.
    borderColor: theme.color.border.default,
    backgroundColor: theme.color.bg.subtle,
    color: theme.color.text.primary,
  },
  cell: {
    ...theme.numeric,
    minWidth: theme.size.touchTarget.min,
    paddingHorizontal: theme.space[0],
    textAlign: 'center',
  },
  figure: { ...theme.typography.numberLarge, ...theme.numeric, textAlign: 'center' },
  sides: { flexDirection: 'row', alignItems: 'center', gap: theme.space[2] },
  // Cede él, no los botones.
  grow: { flex: 1, minWidth: 0 },
  multiline: { textAlignVertical: 'top' },
  focused: { borderColor: theme.color.border.focus, borderWidth: theme.borderWidth.strong },
  invalid: { borderColor: theme.color.feedback.danger, borderWidth: theme.borderWidth.strong },
  disabled: { opacity: theme.opacity.disabled },
}));

/**
 * Campo de texto con etiqueta visible, ayuda y error. El error lleva `accessibilityLiveRegion` y rol `alert`, así que
 * TalkBack lo anuncia al aparecer; además de en color, el campo se distingue por el grosor del borde y por el propio texto.
 */
export function Input({
  label,
  accessibilityLabel,
  helper,
  error,
  disabled = false,
  multiline = false,
  cell = false,
  figure = false,
  before,
  after,
  ...rest
}: InputProps) {
  const styles = useStyles();
  const theme = useTheme();
  const labelId = useId();
  const [focused, setFocused] = useState(false);
  const invalid = error !== undefined && error !== '';
  const hint = invalid ? error : helper;
  const hasSides = before !== undefined || after !== undefined;

  const field = (
    <TextInput
      {...rest}
      multiline={multiline}
      editable={!disabled}
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityLabelledBy={accessibilityLabel === undefined && !cell ? labelId : undefined}
      accessibilityHint={hint}
      accessibilityState={{ disabled }}
      allowFontScaling
      maxFontSizeMultiplier={theme.maxFontScale[figure ? 'numberLarge' : 'body']}
      placeholderTextColor={theme.color.text.secondary}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={[
        styles.input,
        cell ? styles.cell : undefined,
        figure ? styles.figure : undefined,
        hasSides ? styles.grow : undefined,
        multiline ? styles.multiline : undefined,
        focused ? styles.focused : undefined,
        invalid ? styles.invalid : undefined,
        disabled ? styles.disabled : undefined,
      ]}
    />
  );

  return (
    <View style={styles.field}>
      {cell ? null : (
        <Text variant="label" nativeID={labelId}>
          {label}
        </Text>
      )}
      {hasSides ? (
        <View style={styles.sides}>
          {before}
          {field}
          {after}
        </View>
      ) : (
        field
      )}
      {cell ? null : invalid ? (
        <Text
          variant="caption"
          tone="danger"
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
        >
          {error}
        </Text>
      ) : helper !== undefined ? (
        <Text variant="caption" tone="secondary">
          {helper}
        </Text>
      ) : null}
    </View>
  );
}
