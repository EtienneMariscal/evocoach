import {
  CONTRAST_REQUIREMENTS,
  colorAt,
  contrastRatio,
  relativeLuminance,
  type ColorPath,
} from '../contrast';
import { darkColors, lightColors, type ThemeColors } from '../themes';

const SCHEMES: (readonly [string, ThemeColors])[] = [
  ['claro', lightColors],
  ['oscuro', darkColors],
];

/** Todas las rutas `grupo.clave` de los colores semánticos. */
function allColorPaths(colors: ThemeColors): ColorPath[] {
  return Object.entries(colors).flatMap(([group, entries]) =>
    Object.keys(entries as Record<string, string>).map((key) => `${group}.${key}` as ColorPath),
  );
}

describe('contrastRatio', () => {
  it('da 21 entre negro y blanco y 1 entre dos colores iguales', () => {
    expect(contrastRatio('#000000', '#FFFFFF')).toBeCloseTo(21, 5);
    expect(contrastRatio('#FFFFFF', '#000000')).toBeCloseTo(21, 5);
    expect(contrastRatio('#336699', '#336699')).toBeCloseTo(1, 5);
  });

  it('coincide con el valor de referencia de WCAG para el gris #767676 sobre blanco (4,54)', () => {
    expect(contrastRatio('#767676', '#FFFFFF')).toBeCloseTo(4.54, 2);
  });

  it('rechaza un color que no es #RRGGBB', () => {
    expect(() => relativeLuminance('red')).toThrow('#RRGGBB');
    expect(() => relativeLuminance('#FFF')).toThrow('#RRGGBB');
    expect(() => relativeLuminance('#GGGGGG')).toThrow('#RRGGBB');
  });
});

describe.each(SCHEMES)('contraste del tema %s (WCAG 2.2 AA)', (_name, colors) => {
  it.each(CONTRAST_REQUIREMENTS.map((r) => [`${r.fg} sobre ${r.bg}`, r] as const))(
    '%s',
    (_label, requirement) => {
      const ratio = contrastRatio(colorAt(colors, requirement.fg), colorAt(colors, requirement.bg));
      expect(ratio).toBeGreaterThanOrEqual(requirement.min);
    },
  );

  it('todos los colores son #RRGGBB (la prueba de contraste solo sabe leer ese formato)', () => {
    for (const path of allColorPaths(colors)) {
      expect(colorAt(colors, path)).toMatch(/^#[0-9A-F]{6}$/i);
    }
  });
});

describe('cobertura de los pares', () => {
  it('todo color semántico aparece en algún par de CONTRAST_REQUIREMENTS', () => {
    const covered = new Set<string>(CONTRAST_REQUIREMENTS.flatMap((r) => [r.fg, r.bg]));
    const missing = allColorPaths(lightColors).filter((path) => !covered.has(path));

    // Si falla: has añadido un color sin decir sobre qué fondo se usa (ni con qué contraste mínimo).
    expect(missing).toEqual([]);
  });

  it('todos los pares se refieren a colores que existen', () => {
    const existing = new Set<string>(allColorPaths(lightColors));
    for (const requirement of CONTRAST_REQUIREMENTS) {
      expect(existing.has(requirement.fg)).toBe(true);
      expect(existing.has(requirement.bg)).toBe(true);
    }
  });

  it('el control negativo detecta un par que no cumple', () => {
    // Texto secundario claro sobre un fondo claro: por debajo de 4,5.
    const broken: ThemeColors = {
      ...lightColors,
      text: { ...lightColors.text, secondary: '#B9BDC6' },
    };
    const ratio = contrastRatio(colorAt(broken, 'text.secondary'), colorAt(broken, 'bg.canvas'));

    expect(ratio).toBeLessThan(4.5);
  });
});
