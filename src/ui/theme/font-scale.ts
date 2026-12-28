import { useWindowDimensions } from 'react-native';

import { useTheme } from './ThemeProvider';
import type { TypographyRole } from './tokens';

/** El tamaño de letra que la persona ha elegido en su móvil: 1 es el normal y 2 el máximo de Android. */
export function useFontScale(): number {
  return useWindowDimensions().fontScale;
}

/**
 * Un rol tipográfico para el título de una cabecera, que pinta la librería de navegación: su alto es fijo y no admite un tope de escala, así que el tope va ya
 * descontado del tamaño.
 */
export function useBarTextStyle(role: TypographyRole) {
  const theme = useTheme();
  const fontScale = useFontScale();
  const style = theme.typography[role];
  const factor = Math.min(1, theme.maxFixedScale.bar / fontScale);
  return { ...style, fontSize: style.fontSize * factor, lineHeight: style.lineHeight * factor };
}
