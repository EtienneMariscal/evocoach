import type { TextStyle, ViewStyle } from 'react-native';

/**
 * Tokens de diseño que NO dependen del tema claro u oscuro (plan §16): espaciado, radios, tipografía, elevación,
 * movimiento, tamaños y estados. Los colores, que sí cambian con el tema, están en `themes.ts`.
 *
 * Los valores son un placeholder neutro y funcional: la estética se define aparte y solo cambia este fichero y `themes.ts`,
 * sin tocar ninguna pantalla. Nada fuera de `src/ui/theme` escribe colores, espaciados ni tamaños literales (lo comprueba
 * ESLint).
 */

/** Escala de 4 pt: `space[0]`…`space[8]` = 0, 4, 8, 12, 16, 24, 32, 48, 64. */
export const space = {
  0: 0,
  1: 4,
  2: 8,
  3: 12,
  4: 16,
  5: 24,
  6: 32,
  7: 48,
  8: 64,
} as const;
export type SpaceToken = keyof typeof space;

export const radius = {
  none: 0,
  sm: 4,
  md: 8,
  lg: 16,
  /** Cualquier valor mayor que la mitad del lado más corto da una forma de píldora o círculo. */
  full: 9999,
} as const;
export type RadiusToken = keyof typeof radius;

/**
 * Familias tipográficas. Placeholder: `undefined` = la fuente del sistema. Cuando haya fuentes propias (`expo-font`) solo
 * cambia este objeto. `numeric` lleva cifras tabulares (macros, pesos, series) para que las columnas no «bailen».
 */
export const fontFamily: Record<'display' | 'body' | 'numeric', string | undefined> = {
  display: undefined,
  body: undefined,
  numeric: undefined,
};

export type TypographyRole =
  'display' | 'title' | 'heading' | 'body' | 'bodyStrong' | 'label' | 'caption';

type TypographyStyle = Required<
  Pick<TextStyle, 'fontSize' | 'lineHeight' | 'fontWeight' | 'letterSpacing'>
> &
  Pick<TextStyle, 'fontFamily'>;

/**
 * Roles tipográficos (tamaños en sp: escalan con la fuente del sistema, así que ninguna pantalla puede fijar la altura de
 * un texto). Cada uno trae tamaño, interlineado, peso y espaciado.
 */
export const typography: Record<TypographyRole, TypographyStyle> = {
  display: {
    fontFamily: fontFamily.display,
    fontSize: 32,
    lineHeight: 40,
    fontWeight: '700',
    letterSpacing: -0.25,
  },
  title: {
    fontFamily: fontFamily.display,
    fontSize: 24,
    lineHeight: 32,
    fontWeight: '700',
    letterSpacing: 0,
  },
  heading: {
    fontFamily: fontFamily.display,
    fontSize: 20,
    lineHeight: 28,
    fontWeight: '600',
    letterSpacing: 0,
  },
  body: {
    fontFamily: fontFamily.body,
    fontSize: 16,
    lineHeight: 24,
    fontWeight: '400',
    letterSpacing: 0.15,
  },
  bodyStrong: {
    fontFamily: fontFamily.body,
    fontSize: 16,
    lineHeight: 24,
    fontWeight: '600',
    letterSpacing: 0.15,
  },
  label: {
    fontFamily: fontFamily.body,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '500',
    letterSpacing: 0.1,
  },
  caption: {
    fontFamily: fontFamily.body,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '400',
    letterSpacing: 0.4,
  },
};

/** Se mezcla con cualquier rol para mostrar cifras: `{ ...theme.typography.body, ...theme.numeric }`. */
export const numeric: Pick<TextStyle, 'fontFamily' | 'fontVariant'> = {
  fontFamily: fontFamily.numeric,
  fontVariant: ['tabular-nums'],
};

export type ElevationToken = 0 | 1 | 2 | 3;
type ElevationStyle = Pick<
  ViewStyle,
  'elevation' | 'shadowColor' | 'shadowOffset' | 'shadowOpacity' | 'shadowRadius'
>;

/** Sombra (Android: `elevation`; iOS: `shadow*`). 0 = plano; 3 = lo más alto (modales y hojas). */
export const elevation: Record<ElevationToken, ElevationStyle> = {
  0: {
    elevation: 0,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0,
    shadowRadius: 0,
  },
  1: {
    elevation: 1,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.12,
    shadowRadius: 2,
  },
  2: {
    elevation: 3,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.16,
    shadowRadius: 6,
  },
  3: {
    elevation: 8,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.2,
    shadowRadius: 16,
  },
};

/** Duración (ms) de las animaciones. Con «reducir movimiento» activo (`useReduceMotion`) se anulan. */
export const duration = { fast: 120, base: 200, slow: 320 } as const;
export type DurationToken = keyof typeof duration;

/** Curva de aceleración estándar (los cuatro puntos de una `cubic-bezier`). */
export const easing = { standard: [0.2, 0, 0, 1] } as const;

export const size = {
  /** Objetivo táctil mínimo en dp (accesibilidad: regla 8 de CLAUDE.md). */
  touchTarget: { min: 48 },
  icon: { sm: 16, md: 24, lg: 32 },
  /** Ancho máximo del contenido en pantallas anchas (tablets y plegables). */
  maxContentWidth: 640,
} as const;

export const opacity = {
  /** Controles desactivados. Nunca es el único aviso: va acompañado de `accessibilityState.disabled`. */
  disabled: 0.4,
  /** Superficie pulsada. */
  pressed: 0.8,
} as const;

/** Grosor de los bordes: el normal de un control y el reforzado (foco, error). */
export const borderWidth = { default: 1, strong: 2 } as const;

/** Anillo de foco (teclado y lectores de pantalla externos). Su color es `color.border.focus`. */
export const focusRing = { width: 2, offset: 2 } as const;
