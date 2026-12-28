import { Platform, useWindowDimensions } from 'react-native';

import { useFontScale, useTheme } from './ThemeProvider';
import type { TypographyRole } from './tokens';

/** Lo que ocupan en una cabecera, además del título, la flecha de volver y los márgenes (dp). */
const BACK_BUTTON_AND_MARGINS = 92;
/** El ancho medio de una letra de los títulos, en proporción a su tamaño. */
const LETTER_WIDTH = 0.55;

/**
 * El estilo del título de una cabecera, que pinta la librería de navegación: su alto es fijo y no admite un tope de escala, así que el tope va ya descontado del
 * tamaño. Con `title`, si es largo, la letra crece solo hasta donde cabe entero (nunca por debajo de su tamaño normal).
 */
export function useBarTitleStyle(title?: string) {
  const theme = useTheme();
  const fontScale = useFontScale();
  const { width } = useWindowDimensions();
  const style = theme.typography.heading;
  const { bar } = theme.maxFixedScale;
  const fits =
    title === undefined || title === ''
      ? bar
      : (width - BACK_BUTTON_AND_MARGINS) / (title.length * LETTER_WIDTH * style.fontSize);
  const factor = Math.min(1, Math.max(1, Math.min(bar, fits)) / fontScale);
  return { ...style, fontSize: style.fontSize * factor, lineHeight: style.lineHeight * factor };
}

/** Desde Android 14 (API 34), el sistema hace crecer menos lo que ya es grande: la letra y también el interlineado. */
export const systemScalesLargeLess = (): boolean =>
  Platform.OS === 'android' && Platform.Version >= 34;

/**
 * El interlineado de un texto cuya letra tiene un tope. En Android, React Native le pone el tope a la letra pero no al interlineado: al 200 %, los renglones de un
 * título quedaban muy separados.
 */
export function useCappedLineHeight(role: TypographyRole, maxScale: number): number {
  const { lineHeight } = useTheme().typography[role];
  const fontScale = useFontScale();
  return Platform.OS === 'android' && !systemScalesLargeLess()
    ? lineHeight * Math.min(1, maxScale / fontScale)
    : lineHeight;
}
