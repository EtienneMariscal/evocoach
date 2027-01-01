import type { TextStyle, ViewStyle } from 'react-native';

/**
 * Tokens de diseño que NO dependen del tema claro u oscuro (plan §16): espaciado, radios, tipografía, elevación,
 * movimiento, tamaños y estados. Los colores, que sí cambian con el tema, están en `themes.ts`.
 *
 * Los valores vienen del sistema de diseño de Claude Design (ADR 0020, «evocoach Sistema», v0.1). Nada fuera de
 * `src/ui/theme` escribe colores, espaciados ni tamaños literales (lo comprueba ESLint): la estética se cambia aquí y en
 * `themes.ts`, sin tocar ninguna pantalla.
 */

/** Escala de 4 pt: `space[0]`…`space[8]` = 0, 4, 8, 12, 16, 24, 32, 48, 64. El 20 del diseño va en `density`. */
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

/**
 * Radios del diseño: `sm` chip (8), `md` campo y foto (12), `lg` recuadro dentro de una tarjeta (16), `xl` tarjeta, fila suelta
 * y hoja inferior (24), `full` botón y barra de pestañas (ADR 0104).
 */
export const radius = {
  none: 0,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  /** Cualquier valor mayor que la mitad del lado más corto da una forma de píldora o círculo. */
  full: 9999,
} as const;
export type RadiusToken = keyof typeof radius;

export type Density = 'client' | 'pro';
type DensityTokens = {
  /** Margen lateral de la pantalla. */
  margin: number;
  cardPaddingX: number;
  cardPaddingY: number;
  /** Separación entre tarjetas y entre bloques de una pantalla. */
  cardGap: number;
};

/**
 * Densidad por zona (diseño: «Cliente · aireado, Profesional · denso»). El cliente ve poca información cada vez y la ve
 * con aire; el profesional compara muchas filas. `Screen` y `Card` la reciben con la prop `density`.
 */
export const density: Record<Density, DensityTokens> = {
  client: { margin: 20, cardPaddingX: 20, cardPaddingY: 20, cardGap: 16 },
  pro: { margin: 16, cardPaddingX: 16, cardPaddingY: 12, cardGap: 12 },
};

/**
 * Caras tipográficas (Space Grotesk para titulares y números, Inter para texto y etiquetas). En React Native un peso es
 * una cara distinta con su propio nombre: se usa `fontFamily` con la cara exacta y NO `fontWeight`, que con una fuente
 * propia en Android sintetiza negrita encima. Los ficheros están en `fonts.ts` y se cargan con `useAppFonts`.
 */
export const fontFace = {
  displaySemiBold: 'SpaceGrotesk_600SemiBold',
  displayBold: 'SpaceGrotesk_700Bold',
  textRegular: 'Inter_400Regular',
  textMedium: 'Inter_500Medium',
  textSemiBold: 'Inter_600SemiBold',
} as const;
export type FontFace = (typeof fontFace)[keyof typeof fontFace];

/**
 * Roles tipográficos del diseño. Los nombres de los roles originales del plan se conservan (las pantallas no cambian):
 *
 *   display     «número hero» (56/56): un solo dato enorme, p. ej. el peso del check-in. NO es un encabezado.
 *   numberLarge «número grande» (40/44): kcal restantes, peso, cuenta atrás del descanso.
 *   title       título de pantalla (28/34)
 *   heading     título de sección (20/26)
 *   body        texto (16/24) y bodyStrong su variante en semibold, para nombres y énfasis
 *   secondary   descripciones y subtítulos (14/20)
 *   label       etiquetas, cabeceras de columna y pestañas (12/16, medium)
 *   button      texto de botón (16/20, semibold)
 *   caption     ayuda y avisos bajo un campo (12/16)
 */
export type TypographyRole =
  | 'display'
  | 'numberLarge'
  | 'title'
  | 'heading'
  | 'body'
  | 'bodyStrong'
  | 'secondary'
  | 'label'
  | 'button'
  | 'caption';

type TypographyStyle = Required<Pick<TextStyle, 'fontSize' | 'lineHeight' | 'letterSpacing'>> & {
  fontFamily: FontFace;
};

/**
 * Tamaños en sp: escalan con la fuente del sistema, así que ninguna pantalla puede fijar la altura de un texto. Cada rol
 * trae familia (cara), tamaño, interlineado y espaciado.
 */
export const typography: Record<TypographyRole, TypographyStyle> = {
  display: {
    fontFamily: fontFace.displayBold,
    fontSize: 56,
    lineHeight: 56,
    letterSpacing: -1,
  },
  numberLarge: {
    fontFamily: fontFace.displayBold,
    fontSize: 40,
    lineHeight: 44,
    letterSpacing: -1,
  },
  title: {
    fontFamily: fontFace.displaySemiBold,
    fontSize: 28,
    lineHeight: 34,
    letterSpacing: 0,
  },
  heading: {
    fontFamily: fontFace.displaySemiBold,
    fontSize: 20,
    lineHeight: 26,
    letterSpacing: 0,
  },
  body: {
    fontFamily: fontFace.textRegular,
    fontSize: 16,
    lineHeight: 24,
    letterSpacing: 0,
  },
  bodyStrong: {
    fontFamily: fontFace.textSemiBold,
    fontSize: 16,
    lineHeight: 24,
    letterSpacing: 0,
  },
  secondary: {
    fontFamily: fontFace.textRegular,
    fontSize: 14,
    lineHeight: 20,
    letterSpacing: 0,
  },
  label: {
    fontFamily: fontFace.textMedium,
    fontSize: 12,
    lineHeight: 16,
    letterSpacing: 0,
  },
  button: {
    fontFamily: fontFace.textSemiBold,
    fontSize: 16,
    lineHeight: 20,
    letterSpacing: 0,
  },
  caption: {
    fontFamily: fontFace.textRegular,
    fontSize: 12,
    lineHeight: 16,
    letterSpacing: 0,
  },
};

/**
 * Cuánto crece cada texto, como mucho, con el tamaño de letra del sistema. El que ya es grande crece menos, en la misma medida que desde Android 14 (28 sp al
 * 200 % son 37, no 56): si no, una palabra de un título no cabe en la pantalla. En un Android anterior lo hacemos nosotros (ADR 0099).
 */
export const maxFontScale: Record<TypographyRole, number> = {
  display: 1.1,
  numberLarge: 1.2,
  title: 1.3,
  heading: 1.7,
  body: 2,
  bodyStrong: 2,
  secondary: 2,
  label: 2,
  button: 2,
  caption: 2,
};

/** Lo mismo, donde el alto o el ancho es fijo: la letra de las cabeceras y las pestañas (`bar`) y las casillas y opciones (`control`). */
export const maxFixedScale = { bar: 1.3, control: 1.5 } as const;

/** Desde qué tamaño de letra una palabra que no cabe se parte con guion y por sílabas, en vez de por cualquier letra. */
export const hyphenateFromScale = 1.5;

/**
 * Cifras tabulares (macros, pesos, series): las columnas no «bailan». Los datos van en Space Grotesk semibold (diseño:
 * «Número Space Grotesk + unidad Inter secundaria»); `Text` cambia la familia solo si el rol no es ya de Space Grotesk.
 */
export const numeric: Required<Pick<TextStyle, 'fontFamily' | 'fontVariant'>> = {
  fontFamily: fontFace.displaySemiBold,
  fontVariant: ['tabular-nums'],
};

/** Nivel de profundidad: 0 plano, 1 tarjeta, 2 y 3 lo que flota (la barra de pestañas, un aviso). Los valores, que cambian con el tema, están en `themes.ts`. */
export type ElevationToken = 0 | 1 | 2 | 3;
export type ElevationStyle = Pick<ViewStyle, 'boxShadow'>;

/**
 * Duración (ms) de las animaciones. `press` es la del botón pulsado y `fill` la de anillos y barras de progreso (400–600 en
 * el diseño). Con «reducir movimiento» activo (`useReduceMotion`) se anulan.
 */
export const duration = { press: 100, fast: 150, base: 200, slow: 250, fill: 550 } as const;
export type DurationToken = keyof typeof duration;

/** Curva de aceleración estándar del diseño, «ease-out» (los cuatro puntos de una `cubic-bezier`). */
export const easing = { standard: [0.2, 0.8, 0.2, 1] } as const;

export const size = {
  /**
   * Objetivo táctil mínimo en dp (accesibilidad: regla 8 de CLAUDE.md). `workout` y `workoutMax` son los del registro de
   * entreno (56–64): se pulsa con prisa y a veces con las manos sudadas.
   */
  touchTarget: { min: 48, workout: 56, workoutMax: 64 },
  icon: { sm: 16, md: 24, lg: 32 },
  /** Grosor del trazo de los iconos (línea fina, terminaciones redondeadas). */
  iconStroke: 1.75,
  /** Alto del dibujo de un filtro (`Chip`); lo que se toca mide `touchTarget.min`. */
  chip: 36,
  /** Alto mínimo de la barra de pestañas flotante. */
  tabBar: 64,
  /** Anillo de progreso (diámetro y grosor), junto a un texto, en una cabecera o protagonista, y barra (alto). */
  progress: {
    ring: {
      sm: { side: 24, stroke: 3 },
      md: { side: 56, stroke: 5 },
      lg: { side: 112, stroke: 10 },
    },
    bar: 6,
  },
  /** Círculo con las iniciales de una persona: en una fila y en una cabecera. */
  avatar: { md: 44, lg: 56 },
  /** Ancho máximo del círculo de un día en la fila de la semana. */
  weekDay: 40,
  /** Dibujo pequeño de una tendencia, sin ejes. */
  spark: { width: 120, height: 56 },
  /** Ancho máximo del contenido en pantallas anchas (tablets y plegables). */
  maxContentWidth: 640,
  /** Lo que necesita para leerse, con la letra normal, cada hueco de una fila (`Column`): un campo con un número o un texto. */
  column: { field: 80, text: 128 },
  /**
   * La tabla de series de un entreno: el ancho de sus columnas (la de «Anterior» se queda con lo que sobra) y desde qué ancho de pantalla y hasta qué tamaño de
   * letra cabe. Si no cabe, cada serie va en una ficha con sus campos etiquetados.
   */
  setTable: { index: 24, weight: 56, reps: 56, rpe: 48, minScreen: 360, maxFontScale: 1.15 },
} as const;

export const opacity = {
  /** Controles desactivados. Nunca es el único aviso: va acompañado de `accessibilityState.disabled`. */
  disabled: 0.6,
  /** Superficie pulsada. */
  pressed: 0.85,
} as const;

/** Escala de lo pulsado (el diseño: «escala 0,98 y opacidad 85 %»). */
export const scale = { pressed: 0.98 } as const;

/** Grosor de los bordes: el normal de un control y el reforzado (foco, error). */
export const borderWidth = { default: 1, strong: 2 } as const;

/** Anillo de foco (teclado y lectores de pantalla externos). Su color es `color.border.focus`. */
export const focusRing = { width: 2, offset: 2 } as const;
