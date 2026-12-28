import type { ViewStyle } from 'react-native';

import { systemScalesLargeLess, useFontScale, useTheme } from '../theme';

/**
 * El recuadro de una casilla o el círculo de una opción: crece con la letra, como su marca (con el tamaño fijo, la marca no cabía y dejaba de verse), y se
 * centra con la primera línea del texto que tiene al lado.
 */
export function useControlBox(): { box: ViewStyle; dot: ViewStyle } {
  const theme = useTheme();
  const fontScale = useFontScale();
  const scale = Math.min(fontScale, theme.maxFixedScale.control);
  const side = theme.size.icon.md * scale;
  // Donde el sistema hace crecer menos los renglones, uno al 200 % mide lo mismo que el recuadro.
  const line = systemScalesLargeLess()
    ? side
    : theme.typography.body.lineHeight * Math.min(fontScale, theme.maxFontScale.body);
  return {
    box: { width: side, height: side, marginTop: (line - side) / 2 },
    dot: { width: theme.size.icon.sm * scale, height: theme.size.icon.sm * scale },
  };
}
