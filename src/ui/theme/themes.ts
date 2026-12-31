import {
  borderWidth,
  density,
  duration,
  easing,
  focusRing,
  hyphenateFromScale,
  maxFixedScale,
  maxFontScale,
  numeric,
  opacity,
  radius,
  scale,
  size,
  space,
  typography,
  type ElevationStyle,
  type ElevationToken,
} from './tokens';

/**
 * Colores SEMÁNTICOS (plan §16): se nombran por lo que significan, no por cómo se ven. Ninguna pantalla conoce un valor
 * hexadecimal. Los valores son los del sistema de diseño de Claude Design (ADR 0020); lo que se les exige es el contraste
 * (WCAG 2.2 AA), que comprueba `__tests__/contrast.test.ts` en cada PR. Se escriben como `#RRGGBB` o `rgba(r, g, b, a)`
 * (los translúcidos se componen sobre su superficie al medir el contraste).
 *
 *   bg        fondo de la pantalla (canvas), de las tarjetas (surface), de lo que flota: hojas, menús, modales (raised), de
 *             rellenos sutiles dentro de una tarjeta: campos, chips, fila pulsada (subtle), de fotos y avatares sin imagen
 *             (placeholder) y el velo detrás de una hoja (scrim)
 *   text      texto principal, secundario y el que va sobre un fondo invertido
 *   border    borde de un control que hay que ver para usarlo (default, ≥ 3:1), línea fina decorativa de tarjetas,
 *             separadores y pestañas (subtle) y anillo de foco (focus)
 *   brand     color de marca (`primary`: botón y texto de marca), su contenido (`onPrimary`), el acento para gráficos e
 *             iconos (`accent`: anillos, barras completadas, línea de tendencia) y su tinte del 10 % (`tint`)
 *   feedback  estados del sistema, cada uno con su color de contenido (`on…`)
 *   adherence adherencia alta, media y baja. El estado NUNCA va solo por color: siempre con icono y texto.
 *   progress  pista de una barra o anillo (`track`) y relleno «en curso», neutro (`fill`). Completado = `brand.accent`;
 *             exceso = `feedback.warning`.
 */
export type ThemeColors = {
  bg: {
    canvas: string;
    surface: string;
    raised: string;
    subtle: string;
    placeholder: string;
    scrim: string;
  };
  text: { primary: string; secondary: string; inverse: string };
  border: { default: string; subtle: string; focus: string };
  brand: { primary: string; onPrimary: string; accent: string; tint: string };
  feedback: {
    success: string;
    onSuccess: string;
    warning: string;
    onWarning: string;
    danger: string;
    onDanger: string;
    info: string;
    onInfo: string;
  };
  adherence: { high: string; medium: string; low: string };
  progress: { track: string; fill: string };
};

/**
 * Tema claro (el alternativo del diseño). Dos acentos: `brand.accent` (#0A8FB0, ≥ 3:1) para gráficos e iconos y
 * `brand.primary` (#06607A, ≥ 7:1) para texto y botones. Dos ajustes sobre el diseño, por el contraste: `border.default`
 * (el diseño solo trae el borde fino) y `feedback.danger` (#D3362A en lugar de #D6382B: el original da 4,39:1 sobre el fondo
 * de pantalla). `feedback.info` no existe en el diseño: es neutro, como el texto secundario.
 */
export const lightColors: ThemeColors = {
  bg: {
    canvas: '#F6F7F9',
    surface: '#FFFFFF',
    raised: '#FFFFFF',
    subtle: '#EEF0F3',
    placeholder: '#E9ECF0',
    scrim: 'rgba(15, 17, 21, 0.4)',
  },
  text: { primary: '#0F1115', secondary: '#5B6270', inverse: '#F6F7F9' },
  border: { default: '#7B8290', subtle: '#E3E6EB', focus: '#06607A' },
  brand: {
    primary: '#06607A',
    onPrimary: '#FFFFFF',
    accent: '#0A8FB0',
    tint: 'rgba(10, 143, 176, 0.1)',
  },
  feedback: {
    success: '#087F5B',
    onSuccess: '#FFFFFF',
    warning: '#B45309',
    onWarning: '#FFFFFF',
    danger: '#D3362A',
    onDanger: '#FFFFFF',
    info: '#5B6270',
    onInfo: '#FFFFFF',
  },
  adherence: { high: '#06607A', medium: '#B45309', low: '#D3362A' },
  progress: { track: '#E3E6EB', fill: '#5B6270' },
};

/**
 * Tema oscuro (el principal del diseño): la elevación es tono de superficie, y el acento es el lima #D4FF3A, que sirve igual
 * para gráficos y para texto. Mismas salvedades que el claro con `border.default` y `feedback.info`.
 */
export const darkColors: ThemeColors = {
  bg: {
    canvas: '#0F1115',
    surface: '#191C22',
    raised: '#22262E',
    subtle: '#22262E',
    placeholder: '#22262E',
    scrim: 'rgba(5, 6, 8, 0.6)',
  },
  text: { primary: '#F4F5F7', secondary: '#9AA1AD', inverse: '#0F1115' },
  border: { default: '#6B7280', subtle: 'rgba(255, 255, 255, 0.08)', focus: '#D4FF3A' },
  brand: {
    primary: '#D4FF3A',
    onPrimary: '#0F1115',
    accent: '#D4FF3A',
    tint: 'rgba(212, 255, 58, 0.1)',
  },
  feedback: {
    success: '#34D399',
    onSuccess: '#0F1115',
    warning: '#FFB020',
    onWarning: '#0F1115',
    danger: '#FF5A4F',
    onDanger: '#0F1115',
    info: '#9AA1AD',
    onInfo: '#0F1115',
  },
  adherence: { high: '#D4FF3A', medium: '#FFB020', low: '#FF5A4F' },
  progress: { track: '#2A2F38', fill: 'rgba(230, 232, 236, 0.7)' },
};

/**
 * Profundidad (ADR 0104): en claro, una sombra suave en lugar de un borde; en oscuro, donde una sombra no se ve, un filo claro por
 * dentro (y sombra solo en lo que flota). Es decorativa: nada depende de verla. Android la pinta desde la versión 9 (el filo, desde la 10).
 */
const levels = (card: string, float: string): Record<ElevationToken, ElevationStyle> => ({
  0: {},
  1: { boxShadow: card },
  2: { boxShadow: float },
  3: { boxShadow: float },
});
const lightElevation = levels(
  '0px 1px 2px rgba(15, 17, 21, 0.04), 0px 6px 20px rgba(15, 17, 21, 0.06)',
  '0px 2px 6px rgba(15, 17, 21, 0.06), 0px 14px 34px rgba(15, 17, 21, 0.14)',
);
const darkElevation = levels(
  'inset 0px 0px 0px 1px rgba(255, 255, 255, 0.06)',
  'inset 0px 0px 0px 1px rgba(255, 255, 255, 0.08), 0px 14px 34px rgba(0, 0, 0, 0.55)',
);

export type ColorScheme = 'light' | 'dark';

/**
 * El tema completo que reciben los estilos: los colores de un esquema más todo lo que no cambia con él. Los dos temas
 * tienen exactamente la misma forma.
 */
export type Theme = {
  scheme: ColorScheme;
  color: ThemeColors;
  space: typeof space;
  radius: typeof radius;
  density: typeof density;
  borderWidth: typeof borderWidth;
  typography: typeof typography;
  maxFontScale: typeof maxFontScale;
  maxFixedScale: typeof maxFixedScale;
  hyphenateFromScale: number;
  numeric: typeof numeric;
  elevation: Record<ElevationToken, ElevationStyle>;
  duration: typeof duration;
  easing: typeof easing;
  size: typeof size;
  opacity: typeof opacity;
  scale: typeof scale;
  focusRing: typeof focusRing;
};

const shared = {
  space,
  radius,
  density,
  borderWidth,
  typography,
  maxFontScale,
  maxFixedScale,
  hyphenateFromScale,
  numeric,
  duration,
  easing,
  size,
  opacity,
  scale,
  focusRing,
};

export const lightTheme: Theme = {
  scheme: 'light',
  color: lightColors,
  elevation: lightElevation,
  ...shared,
};
export const darkTheme: Theme = {
  scheme: 'dark',
  color: darkColors,
  elevation: darkElevation,
  ...shared,
};

export const themes: Record<ColorScheme, Theme> = { light: lightTheme, dark: darkTheme };
