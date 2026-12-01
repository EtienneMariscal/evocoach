import { Text as RNText, type TextProps as RNTextProps } from 'react-native';

import { createStyles, type TypographyRole } from '../theme';

/**
 * Color del texto, por significado: `primary` y `secondary` para el contenido; `brand` y los estados para texto de color sobre
 * un fondo normal; `on…` para el texto que va SOBRE el relleno de ese color (su contraste está comprobado en `contrast.ts`).
 */
export type TextTone =
  | 'primary'
  | 'secondary'
  | 'inverse'
  | 'brand'
  | 'success'
  | 'warning'
  | 'danger'
  | 'info'
  | 'onBrand'
  | 'onSuccess'
  | 'onWarning'
  | 'onDanger'
  | 'onInfo';

export type TextProps = Omit<RNTextProps, 'style'> & {
  /** Rol tipográfico (tamaño, interlineado, peso). Por defecto `body`. */
  variant?: TypographyRole;
  /** Por defecto `primary`. */
  tone?: TextTone;
  /** Cifras tabulares (macros, pesos, series): las columnas no «bailan». */
  numeric?: boolean;
  align?: 'left' | 'center' | 'right';
};

const useStyles = createStyles((theme) => ({
  display: theme.typography.display,
  title: theme.typography.title,
  heading: theme.typography.heading,
  body: theme.typography.body,
  bodyStrong: theme.typography.bodyStrong,
  label: theme.typography.label,
  caption: theme.typography.caption,
  numeric: theme.numeric,
  primary: { color: theme.color.text.primary },
  secondary: { color: theme.color.text.secondary },
  inverse: { color: theme.color.text.inverse },
  brand: { color: theme.color.brand.primary },
  success: { color: theme.color.feedback.success },
  warning: { color: theme.color.feedback.warning },
  danger: { color: theme.color.feedback.danger },
  info: { color: theme.color.feedback.info },
  onBrand: { color: theme.color.brand.onPrimary },
  onSuccess: { color: theme.color.feedback.onSuccess },
  onWarning: { color: theme.color.feedback.onWarning },
  onDanger: { color: theme.color.feedback.onDanger },
  onInfo: { color: theme.color.feedback.onInfo },
  alignLeft: { textAlign: 'left' },
  alignCenter: { textAlign: 'center' },
  alignRight: { textAlign: 'right' },
}));

const ALIGN = { left: 'alignLeft', center: 'alignCenter', right: 'alignRight' } as const;

/** Los tres roles de título son encabezados para el lector de pantalla (se puede cambiar con `accessibilityRole`). */
const HEADING_VARIANTS: readonly TypographyRole[] = ['display', 'title', 'heading'];

/**
 * El tamaño de letra escala con el ajuste del sistema (`allowFontScaling`); el tope de 2× evita que el diseño se rompa con
 * el tamaño máximo de Android sin dejar de ser enorme. Un texto nunca tiene una altura fija: crece con la fuente.
 */
const MAX_FONT_SIZE_MULTIPLIER = 2;

export function Text({
  variant = 'body',
  tone = 'primary',
  numeric = false,
  align,
  accessibilityRole,
  maxFontSizeMultiplier = MAX_FONT_SIZE_MULTIPLIER,
  ...rest
}: TextProps) {
  const styles = useStyles();
  return (
    <RNText
      {...rest}
      allowFontScaling
      maxFontSizeMultiplier={maxFontSizeMultiplier}
      accessibilityRole={
        accessibilityRole ?? (HEADING_VARIANTS.includes(variant) ? 'header' : undefined)
      }
      style={[
        styles[variant],
        styles[tone],
        numeric ? styles.numeric : undefined,
        align !== undefined ? styles[ALIGN[align]] : undefined,
      ]}
    />
  );
}
