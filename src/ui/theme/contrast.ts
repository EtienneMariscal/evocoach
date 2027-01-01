import type { ThemeColors } from './themes';

/**
 * Contraste WCAG 2.2 entre dos colores. Es puro (sin React Native) para poder usarlo en una prueba de Jest que hace de
 * «script de contraste» del CI (plan §8.2 y §16). Lee `#RRGGBB` y `rgba(r, g, b, a)`: un color translúcido (el tinte del
 * acento, el progreso neutro) se compone sobre el fondo ANTES de medir, que es lo que ve el ojo.
 */
type Rgba = readonly [red: number, green: number, blue: number, alpha: number];

const HEX = /^#([0-9a-f]{6})$/i;
const RGBA = /^rgba\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d*\.?\d+)\s*\)$/i;

function invalid(color: string): never {
  throw new Error(
    `Color no válido para el contraste: ${color} (se espera #RRGGBB o rgba(r, g, b, a))`,
  );
}

function parseColor(color: string): Rgba {
  const hex = HEX.exec(color);
  if (hex?.[1] !== undefined) {
    const n = parseInt(hex[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 1];
  }
  const rgba = RGBA.exec(color);
  if (rgba !== null) {
    const [red, green, blue, alpha] = [rgba[1], rgba[2], rgba[3], rgba[4]].map(Number) as [
      number,
      number,
      number,
      number,
    ];
    if (red > 255 || green > 255 || blue > 255 || alpha > 1) {
      return invalid(color);
    }
    return [red, green, blue, alpha];
  }
  return invalid(color);
}

/** `fg` (que puede ser translúcido) pintado sobre `bg` (opaco): los tres canales resultantes. */
function composite(fg: Rgba, bg: Rgba): readonly [number, number, number] {
  const [red, green, blue, alpha] = fg;
  return [
    red * alpha + bg[0] * (1 - alpha),
    green * alpha + bg[1] * (1 - alpha),
    blue * alpha + bg[2] * (1 - alpha),
  ];
}

function opaque(color: string, role: string): Rgba {
  const parsed = parseColor(color);
  if (parsed[3] < 1) {
    throw new Error(
      `El ${role} ${color} es translúcido: compónlo antes sobre una superficie opaca.`,
    );
  }
  return parsed;
}

function channel(value: number): number {
  const s = value / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

function luminanceOf([red, green, blue]: readonly [number, number, number]): number {
  return 0.2126 * channel(red) + 0.7152 * channel(green) + 0.0722 * channel(blue);
}

export function relativeLuminance(color: string): number {
  const [red, green, blue] = opaque(color, 'color');
  return luminanceOf([red, green, blue]);
}

/** El color de `fg` pintado sobre `bg`, como `#RRGGBB` (para medir un fondo translúcido sobre su superficie). */
export function compositeOver(fg: string, bg: string): string {
  const [red, green, blue] = composite(parseColor(fg), opaque(bg, 'fondo'));
  const hex = (value: number) => Math.round(value).toString(16).padStart(2, '0');
  return `#${hex(red)}${hex(green)}${hex(blue)}`.toUpperCase();
}

/** Contraste de `fg` sobre `bg`. `fg` puede ser translúcido; `bg` tiene que ser opaco. */
export function contrastRatio(fg: string, bg: string): number {
  const background = opaque(bg, 'fondo');
  const [light, dark] = [
    luminanceOf(composite(parseColor(fg), background)),
    luminanceOf([background[0], background[1], background[2]]),
  ].sort((x, y) => y - x);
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
  /** Si `bg` es translúcido (un tinte), la superficie opaca sobre la que se pinta. */
  over?: ColorPath;
};

/** El contraste de un par en un tema, componiendo `bg` sobre `over` si hace falta. */
export function requirementRatio(colors: ThemeColors, requirement: ContrastRequirement): number {
  const background = colorAt(colors, requirement.bg);
  const base =
    requirement.over === undefined
      ? background
      : compositeOver(background, colorAt(colors, requirement.over));
  return contrastRatio(colorAt(colors, requirement.fg), base);
}

const SURFACES = ['bg.canvas', 'bg.surface', 'bg.raised'] as const;
/** Rellenos sutiles que van DENTRO de una tarjeta o de un campo: texto sobre ellos, pero no son una pantalla. */
const FILLS = ['bg.subtle', 'bg.placeholder'] as const;
const STATES = ['success', 'warning', 'danger', 'info'] as const;

function onEverySurface(fg: ColorPath, min: 3 | 4.5): ContrastRequirement[] {
  return SURFACES.map((bg) => ({ fg, bg, min }));
}

/**
 * Pares de colores que se usan juntos y el contraste mínimo de cada uno. TODO color semántico tiene que aparecer aquí o en
 * `CONTRAST_EXEMPT` (lo exige la prueba): añadir un token nuevo sin decir sobre qué fondo se usa hace fallar el CI.
 */
export const CONTRAST_REQUIREMENTS: readonly ContrastRequirement[] = [
  // Texto
  ...onEverySurface('text.primary', 4.5),
  ...onEverySurface('text.secondary', 4.5),
  ...FILLS.flatMap((bg) => [
    { fg: 'text.primary', bg, min: 4.5 } as const,
    { fg: 'text.secondary', bg, min: 4.5 } as const,
  ]),
  { fg: 'text.inverse', bg: 'text.primary', min: 4.5 },
  // Bordes de control y foco: hay que verlos para usar el campo (WCAG 1.4.11)
  ...onEverySurface('border.default', 3),
  { fg: 'border.default', bg: 'bg.subtle', min: 3 },
  ...onEverySurface('border.focus', 3),
  { fg: 'border.focus', bg: 'bg.subtle', min: 3 },
  // Marca: `primary` se usa como texto y como relleno de botón; `accent` solo como gráfico
  ...onEverySurface('brand.primary', 4.5),
  { fg: 'brand.onPrimary', bg: 'brand.primary', min: 4.5 },
  ...onEverySurface('brand.accent', 3),
  { fg: 'brand.accent', bg: 'progress.track', min: 3 },
  // El visto de un día entrenado, sobre su círculo
  { fg: 'brand.onPrimary', bg: 'brand.accent', min: 3 },
  ...SURFACES.flatMap((over) => [
    { fg: 'brand.primary', bg: 'brand.tint', over, min: 4.5 } as const,
    { fg: 'text.primary', bg: 'brand.tint', over, min: 4.5 } as const,
  ]),
  // Lo de la última vez, en la fila de una serie guardada
  { fg: 'text.secondary', bg: 'brand.tint', over: 'bg.canvas', min: 4.5 },
  // Estados: como texto, como relleno con su contenido encima y como icono sobre un relleno sutil
  ...STATES.flatMap((state) => [
    ...onEverySurface(`feedback.${state}`, 4.5),
    {
      fg: `feedback.on${state[0]?.toUpperCase() ?? ''}${state.slice(1)}` as ColorPath,
      bg: `feedback.${state}`,
      min: 4.5,
    } as const,
    { fg: `feedback.${state}`, bg: 'bg.subtle', min: 3 } as const,
  ]),
  // Adherencia: el porcentaje se escribe en este color, así que cuenta como texto
  ...onEverySurface('adherence.high', 4.5),
  ...onEverySurface('adherence.medium', 4.5),
  ...onEverySurface('adherence.low', 4.5),
  // Progreso: el relleno «en curso» y el de «exceso» sobre la pista
  { fg: 'progress.fill', bg: 'progress.track', min: 3 },
  { fg: 'feedback.warning', bg: 'progress.track', min: 3 },
];

/**
 * Colores que NO se miden, cada uno con el motivo. Una excepción sin motivo no pasa la prueba.
 */
export const CONTRAST_EXEMPT: Partial<Record<ColorPath, string>> = {
  'bg.scrim': 'Velo que atenúa lo de detrás de una hoja: no lleva texto ni es un componente.',
  'border.subtle':
    'Línea fina decorativa de tarjetas, separadores y pestañas: nada depende de verla. Los controles usan border.default.',
};
