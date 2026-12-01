import type { ThemeColors } from './themes';

/**
 * Contraste WCAG 2.2 entre dos colores `#RRGGBB`. Es puro (sin React Native) para poder usarlo en una prueba de Jest que
 * hace de «script de contraste» del CI (plan §8.2 y §16).
 */
function channel(value: number): number {
  const s = value / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

export function relativeLuminance(hex: string): number {
  const match = /^#([0-9a-f]{6})$/i.exec(hex);
  if (match?.[1] === undefined) {
    throw new Error(`Color no válido para el contraste: ${hex} (se espera #RRGGBB)`);
  }
  const n = parseInt(match[1], 16);
  return (
    0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255)
  );
}

export function contrastRatio(a: string, b: string): number {
  const [light, dark] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x);
  return ((light ?? 0) + 0.05) / ((dark ?? 0) + 0.05);
}

/** Ruta de un color dentro de `ThemeColors`, p. ej. `text.primary`. */
export type ColorPath = {
  [G in keyof ThemeColors]: `${G & string}.${keyof ThemeColors[G] & string}`;
}[keyof ThemeColors];

export function colorAt(colors: ThemeColors, path: ColorPath): string {
  const [group, key] = path.split('.') as [keyof ThemeColors, string];
  return (colors[group] as Record<string, string>)[key] ?? '';
}

export type ContrastRequirement = {
  /** Color del texto o del elemento gráfico. */
  fg: ColorPath;
  /** Color del fondo sobre el que se dibuja. */
  bg: ColorPath;
  /** 4,5 para texto normal (también el de los estados y la marca, que se usan como texto); 3 para bordes y gráficos. */
  min: 3 | 4.5;
};

const SURFACES = ['bg.canvas', 'bg.surface', 'bg.raised'] as const;

function onEverySurface(fg: ColorPath, min: 3 | 4.5): ContrastRequirement[] {
  return SURFACES.map((bg) => ({ fg, bg, min }));
}

/**
 * Pares de colores que se usan juntos y el contraste mínimo de cada uno. TODO color semántico tiene que aparecer aquí (lo
 * exige la prueba): añadir un token nuevo sin decir sobre qué fondo se usa hace fallar el CI.
 */
export const CONTRAST_REQUIREMENTS: readonly ContrastRequirement[] = [
  ...onEverySurface('text.primary', 4.5),
  ...onEverySurface('text.secondary', 4.5),
  { fg: 'text.inverse', bg: 'text.primary', min: 4.5 },
  ...onEverySurface('border.default', 3),
  ...onEverySurface('border.focus', 3),
  ...onEverySurface('brand.primary', 4.5),
  { fg: 'brand.onPrimary', bg: 'brand.primary', min: 4.5 },
  ...onEverySurface('feedback.success', 4.5),
  { fg: 'feedback.onSuccess', bg: 'feedback.success', min: 4.5 },
  ...onEverySurface('feedback.warning', 4.5),
  { fg: 'feedback.onWarning', bg: 'feedback.warning', min: 4.5 },
  ...onEverySurface('feedback.danger', 4.5),
  { fg: 'feedback.onDanger', bg: 'feedback.danger', min: 4.5 },
  ...onEverySurface('feedback.info', 4.5),
  { fg: 'feedback.onInfo', bg: 'feedback.info', min: 4.5 },
  ...onEverySurface('adherence.high', 3),
  ...onEverySurface('adherence.medium', 3),
  ...onEverySurface('adherence.low', 3),
];
