import { View, type StyleProp, type ViewProps, type ViewStyle } from 'react-native';

import {
  useTheme,
  type ElevationToken,
  type RadiusToken,
  type SpaceToken,
  type ThemeColors,
} from '../theme';

export type BoxProps = Omit<ViewProps, 'style'> & {
  /** Espaciado interior, en pasos de la escala (`theme.space`). */
  padding?: SpaceToken;
  paddingX?: SpaceToken;
  paddingY?: SpaceToken;
  /** Separación entre hijos. */
  gap?: SpaceToken;
  /** Fondo semántico: pantalla, tarjeta o lo que flota. Sin él, transparente. */
  background?: keyof ThemeColors['bg'];
  radius?: RadiusToken;
  elevation?: ElevationToken;
  /** Línea fina de tarjetas y hojas (`border.subtle`): decorativa. Un control que hay que ver usa `border.default`. */
  bordered?: boolean;
  /** Hijos en fila (por defecto, en columna). */
  row?: boolean;
  wrap?: boolean;
  align?: ViewStyle['alignItems'];
  justify?: ViewStyle['justifyContent'];
  flex?: number;
  /** Solo para lo que el diseño no cubre (por ejemplo `alignSelf`); los valores visuales salen de los tokens. */
  style?: StyleProp<ViewStyle>;
};

/**
 * Contenedor con espaciado, fondo, radio y sombra por TOKEN: ningún valor visual literal. Es la base de `Card`, `Screen` y
 * `ListItem`, y lo que se usa en las pantallas para maquetar.
 */
export function Box({
  padding,
  paddingX,
  paddingY,
  gap,
  background,
  radius,
  elevation,
  bordered = false,
  row = false,
  wrap = false,
  align,
  justify,
  flex,
  style,
  ...rest
}: BoxProps) {
  const theme = useTheme();
  const computed: ViewStyle = {
    flexDirection: row ? 'row' : 'column',
    ...(wrap ? { flexWrap: 'wrap' } : null),
    ...(padding !== undefined ? { padding: theme.space[padding] } : null),
    ...(paddingX !== undefined ? { paddingHorizontal: theme.space[paddingX] } : null),
    ...(paddingY !== undefined ? { paddingVertical: theme.space[paddingY] } : null),
    ...(gap !== undefined ? { gap: theme.space[gap] } : null),
    ...(background !== undefined ? { backgroundColor: theme.color.bg[background] } : null),
    ...(radius !== undefined ? { borderRadius: theme.radius[radius] } : null),
    ...(elevation !== undefined ? theme.elevation[elevation] : null),
    ...(bordered
      ? { borderWidth: theme.borderWidth.default, borderColor: theme.color.border.subtle }
      : null),
    ...(align !== undefined ? { alignItems: align } : null),
    ...(justify !== undefined ? { justifyContent: justify } : null),
    ...(flex !== undefined ? { flex } : null),
  };
  return <View {...rest} style={[computed, style]} />;
}
