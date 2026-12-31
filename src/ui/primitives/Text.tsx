import { Text as RNText, type TextProps as RNTextProps } from 'react-native';

import {
  createStyles,
  useCappedLineHeight,
  useFontScale,
  useTheme,
  type TypographyRole,
} from '../theme';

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
  /** Rol tipográfico (familia, tamaño, interlineado). Por defecto `body`. */
  variant?: TypographyRole;
  /** Por defecto `primary`. */
  tone?: TextTone;
  /**
   * Cifras tabulares (macros, pesos, series): las columnas no «bailan». Los datos van en Space Grotesk (diseño: número en
   * Space Grotesk, unidad en Inter); un rol que ya lo es (`display`, `numberLarge`, `title`, `heading`) conserva su peso.
   */
  numeric?: boolean;
  align?: 'left' | 'center' | 'right';
};

/**
 * Dos hojas separadas: un rol tipográfico y un tono pueden llamarse igual (`secondary` es los dos) y en una sola hoja se
 * pisarían.
 */
const useRoleStyles = createStyles((theme) => theme.typography);

/** El color de cada tono; `Icon` usa los mismos. */
export const useToneStyles = createStyles((theme) => ({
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
}));

const useStyles = createStyles((theme) => ({
  numeric: theme.numeric,
  tabular: { fontVariant: theme.numeric.fontVariant },
  alignLeft: { textAlign: 'left' },
  alignCenter: { textAlign: 'center' },
  alignRight: { textAlign: 'right' },
}));

const ALIGN = { left: 'alignLeft', center: 'alignCenter', right: 'alignRight' } as const;

/**
 * Los dos roles de título son encabezados para el lector de pantalla (se puede cambiar con `accessibilityRole`). `display` y
 * `numberLarge` son DATOS grandes (un peso, unas kcal), no títulos: no se anuncian como encabezado.
 */
const HEADING_VARIANTS: readonly TypographyRole[] = ['title', 'heading'];

/** Roles que ya van en Space Grotesk: con `numeric` solo se añaden las cifras tabulares. */
const DISPLAY_FACE_VARIANTS: readonly TypographyRole[] = [
  'display',
  'numberLarge',
  'title',
  'heading',
];

/**
 * El tamaño de letra escala con el ajuste del sistema (`allowFontScaling`) hasta el tope de su rol (`theme.maxFontScale`): el doble, o menos si ya es grande.
 * Un texto nunca tiene una altura fija: crece con la fuente.
 */
export function Text({
  variant = 'body',
  tone = 'primary',
  numeric = false,
  align,
  accessibilityRole,
  maxFontSizeMultiplier,
  ...rest
}: TextProps) {
  const roles = useRoleStyles();
  const tones = useToneStyles();
  const styles = useStyles();
  const theme = useTheme();
  const fontScale = useFontScale();
  const maxScale = maxFontSizeMultiplier ?? theme.maxFontScale[variant];
  const lineHeight = useCappedLineHeight(variant, maxScale);
  return (
    <RNText
      {...rest}
      allowFontScaling
      maxFontSizeMultiplier={maxScale}
      android_hyphenationFrequency={fontScale >= theme.hyphenateFromScale ? 'normal' : 'none'}
      accessibilityRole={
        accessibilityRole ?? (HEADING_VARIANTS.includes(variant) ? 'header' : undefined)
      }
      style={[
        roles[variant],
        { lineHeight },
        tones[tone],
        numeric
          ? DISPLAY_FACE_VARIANTS.includes(variant)
            ? styles.tabular
            : styles.numeric
          : undefined,
        align !== undefined ? styles[ALIGN[align]] : undefined,
      ]}
    />
  );
}
