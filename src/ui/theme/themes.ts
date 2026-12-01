import {
  borderWidth,
  duration,
  easing,
  elevation,
  focusRing,
  numeric,
  opacity,
  radius,
  size,
  space,
  typography,
} from './tokens';

/**
 * Colores SEMÁNTICOS (plan §16): se nombran por lo que significan, no por cómo se ven. Ninguna pantalla conoce un valor
 * hexadecimal. Los valores de `lightColors` y `darkColors` son un placeholder neutro; lo único que se les exige es el
 * contraste (WCAG 2.2 AA), que comprueba `__tests__/contrast.test.ts` en cada PR.
 *
 *   bg        fondo de la pantalla (canvas), de las tarjetas (surface) y de lo que flota: hojas, menús, modales (raised)
 *   text      texto principal, secundario y el que va sobre un fondo invertido
 *   border    borde de un control (default) y anillo de foco (focus)
 *   brand     color de marca y el texto o icono que va encima
 *   feedback  estados del sistema, cada uno con su color de contenido (`on…`)
 *   adherence adherencia alta, media y baja. El estado NUNCA va solo por color: siempre con icono y texto.
 */
export type ThemeColors = {
  bg: { canvas: string; surface: string; raised: string };
  text: { primary: string; secondary: string; inverse: string };
  border: { default: string; focus: string };
  brand: { primary: string; onPrimary: string };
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
};

export const lightColors: ThemeColors = {
  bg: { canvas: '#F5F6F8', surface: '#FFFFFF', raised: '#FFFFFF' },
  text: { primary: '#14161A', secondary: '#4B5260', inverse: '#FFFFFF' },
  border: { default: '#767C89', focus: '#1A56C4' },
  brand: { primary: '#1F5FD6', onPrimary: '#FFFFFF' },
  feedback: {
    success: '#17703A',
    onSuccess: '#FFFFFF',
    warning: '#8F5200',
    onWarning: '#FFFFFF',
    danger: '#B3261E',
    onDanger: '#FFFFFF',
    info: '#0F5CAB',
    onInfo: '#FFFFFF',
  },
  adherence: { high: '#17703A', medium: '#8F5200', low: '#B3261E' },
};

export const darkColors: ThemeColors = {
  bg: { canvas: '#0F1114', surface: '#181B20', raised: '#21252B' },
  text: { primary: '#F2F4F7', secondary: '#A9B0BC', inverse: '#0F1114' },
  border: { default: '#767D8B', focus: '#7AA8FF' },
  brand: { primary: '#7AA8FF', onPrimary: '#0B1220' },
  feedback: {
    success: '#4CC380',
    onSuccess: '#04210F',
    warning: '#F2B01E',
    onWarning: '#1A1300',
    danger: '#FF8A80',
    onDanger: '#2A0A08',
    info: '#6CB4FF',
    onInfo: '#04182E',
  },
  adherence: { high: '#4CC380', medium: '#F2B01E', low: '#FF8A80' },
};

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
  borderWidth: typeof borderWidth;
  typography: typeof typography;
  numeric: typeof numeric;
  elevation: typeof elevation;
  duration: typeof duration;
  easing: typeof easing;
  size: typeof size;
  opacity: typeof opacity;
  focusRing: typeof focusRing;
};

const shared = {
  space,
  radius,
  borderWidth,
  typography,
  numeric,
  elevation,
  duration,
  easing,
  size,
  opacity,
  focusRing,
};

export const lightTheme: Theme = { scheme: 'light', color: lightColors, ...shared };
export const darkTheme: Theme = { scheme: 'dark', color: darkColors, ...shared };

export const themes: Record<ColorScheme, Theme> = { light: lightTheme, dark: darkTheme };
