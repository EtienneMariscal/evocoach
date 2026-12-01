import { StyleSheet, type ImageStyle, type TextStyle, type ViewStyle } from 'react-native';

import { useTheme } from './ThemeProvider';
import type { Theme } from './themes';

type Style = ViewStyle | TextStyle | ImageStyle;

/**
 * Hoja de estilos que depende del tema. Se declara una vez, fuera del componente, con una función del tema:
 *
 *   const useStyles = createStyles((theme) => ({
 *     card: { backgroundColor: theme.color.bg.surface, padding: theme.space[4] },
 *   }));
 *
 *   function Card() {
 *     const styles = useStyles();
 *     return <View style={styles.card} />;
 *   }
 *
 * La hoja se crea una vez por tema (hay dos objetos de tema constantes) y se reutiliza: cambiar de claro a oscuro solo
 * cambia qué hoja devuelve el hook. Es la misma forma que `StyleSheet.create((theme) => …)` de Unistyles v3, así que, si
 * algún día hace falta (ADR 0006), cambiar de implementación se limita a este fichero y a la declaración de cada hoja.
 */
export function createStyles<T extends { [K in keyof T]: Style }>(
  factory: (theme: Theme) => T,
): () => T {
  const cache = new WeakMap<Theme, T>();
  return function useStyles(): T {
    const theme = useTheme();
    let styles = cache.get(theme);
    if (styles === undefined) {
      styles = StyleSheet.create(factory(theme));
      cache.set(theme, styles);
    }
    return styles;
  };
}
