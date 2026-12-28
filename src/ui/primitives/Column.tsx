import type { ReactNode } from 'react';
import { View } from 'react-native';

import { useFontScale, useTheme } from '../theme';

export type ColumnProps = {
  /** Cuánto necesita para leerse: un campo con un número (`field`) o un texto (`text`). Crece con la letra del móvil. */
  min: 'field' | 'text';
  children: ReactNode;
  testID?: string;
};

/**
 * Un hueco de una fila que se reparte el ancho con los demás (`<Box row wrap>`). Con la letra grande, en vez de estrecharse hasta partir las palabras, la fila
 * salta de línea (T10.1, ADR 0099).
 */
export function Column({ min, children, testID }: ColumnProps) {
  const theme = useTheme();
  const fontScale = useFontScale();
  return (
    <View
      testID={testID}
      // Sin `flexShrink`: si es el único hueco de la fila que crece y encoge, Yoga da por cero lo que necesita y la fila no salta nunca de línea.
      style={{
        flexGrow: 1,
        flexBasis: theme.size.column[min] * fontScale,
        maxWidth: '100%',
      }}
    >
      {children}
    </View>
  );
}
