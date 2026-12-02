import {
  CONTRAST_EXEMPT,
  CONTRAST_REQUIREMENTS,
  colorAt,
  compositeOver,
  contrastRatio,
  relativeLuminance,
  requirementRatio,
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

const COLOR_FORMAT = /^(#[0-9A-F]{6}|rgba\(\d{1,3}, \d{1,3}, \d{1,3}, (0|1|0?\.\d+)\))$/i;

describe('contrastRatio', () => {
  it('da 21 entre negro y blanco y 1 entre dos colores iguales', () => {
    expect(contrastRatio('#000000', '#FFFFFF')).toBeCloseTo(21, 5);
    expect(contrastRatio('#FFFFFF', '#000000')).toBeCloseTo(21, 5);
    expect(contrastRatio('#336699', '#336699')).toBeCloseTo(1, 5);
  });

  it('coincide con el valor de referencia de WCAG para el gris #767676 sobre blanco (4,54)', () => {
    expect(contrastRatio('#767676', '#FFFFFF')).toBeCloseTo(4.54, 2);
  });

  it('rechaza un color que no es #RRGGBB ni rgba()', () => {
    expect(() => relativeLuminance('red')).toThrow('#RRGGBB');
    expect(() => relativeLuminance('#FFF')).toThrow('#RRGGBB');
    expect(() => relativeLuminance('#GGGGGG')).toThrow('#RRGGBB');
    expect(() => relativeLuminance('rgba(300, 0, 0, 1)')).toThrow('#RRGGBB');
    expect(() => relativeLuminance('rgba(0, 0, 0, 2)')).toThrow('#RRGGBB');
  });

  it('compone un color translúcido sobre su fondo antes de medir', () => {
    // Blanco al 50 % sobre negro es un gris medio, #808080 (≈ 5,3:1 con el negro), no un blanco (21:1).
    expect(compositeOver('rgba(255, 255, 255, 0.5)', '#000000')).toBe('#808080');
    // (`compositeOver` redondea el canal a 8 bits; `contrastRatio` no: de ahí la tolerancia.)
    expect(contrastRatio('rgba(255, 255, 255, 0.5)', '#000000')).toBeCloseTo(
      contrastRatio('#808080', '#000000'),
      1,
    );
    expect(contrastRatio('rgba(255, 255, 255, 0.5)', '#000000')).toBeLessThan(6);
    // Alfa 1 es el color tal cual; alfa 0, el fondo.
    expect(compositeOver('rgba(18, 52, 86, 1)', '#FFFFFF')).toBe('#123456');
    expect(compositeOver('rgba(18, 52, 86, 0)', '#FFFFFF')).toBe('#FFFFFF');
  });

  it('un fondo translúcido no se puede medir sin componerlo antes', () => {
    expect(() => contrastRatio('#FFFFFF', 'rgba(0, 0, 0, 0.5)')).toThrow('translúcido');
    expect(() => relativeLuminance('rgba(0, 0, 0, 0.5)')).toThrow('translúcido');
  });
});

describe.each(SCHEMES)('contraste del tema %s (WCAG 2.2 AA)', (_name, colors) => {
  it.each(
    CONTRAST_REQUIREMENTS.map(
      (r) =>
        [`${r.fg} sobre ${r.bg}${r.over === undefined ? '' : ` (sobre ${r.over})`}`, r] as const,
    ),
  )('%s', (_label, requirement) => {
    expect(requirementRatio(colors, requirement)).toBeGreaterThanOrEqual(requirement.min);
  });

  it('todos los colores son #RRGGBB o rgba(r, g, b, a) (los dos formatos que sabe leer la prueba)', () => {
    for (const path of allColorPaths(colors)) {
      expect(colorAt(colors, path)).toMatch(COLOR_FORMAT);
    }
  });

  it('un fondo translúcido solo aparece en pares que dicen sobre qué superficie se pinta', () => {
    for (const requirement of CONTRAST_REQUIREMENTS) {
      const background = colorAt(colors, requirement.bg);
      if (background.startsWith('rgba') && !/, 1\)$/.test(background)) {
        expect(requirement.over).toBeDefined();
      }
    }
  });
});

describe('cobertura de los pares', () => {
  it('todo color semántico aparece en algún par de CONTRAST_REQUIREMENTS o está exento con motivo', () => {
    const covered = new Set<string>([
      ...CONTRAST_REQUIREMENTS.flatMap((r) => [r.fg, r.bg]),
      ...Object.keys(CONTRAST_EXEMPT),
    ]);
    const missing = allColorPaths(lightColors).filter((path) => !covered.has(path));

    // Si falla: has añadido un color sin decir sobre qué fondo se usa (ni con qué contraste mínimo).
    expect(missing).toEqual([]);
  });

  it('todos los pares se refieren a colores que existen', () => {
    const existing = new Set<string>(allColorPaths(lightColors));
    for (const requirement of CONTRAST_REQUIREMENTS) {
      expect(existing.has(requirement.fg)).toBe(true);
      expect(existing.has(requirement.bg)).toBe(true);
      if (requirement.over !== undefined) {
        expect(existing.has(requirement.over)).toBe(true);
      }
    }
  });

  it('cada excepción es un color que existe, con un motivo escrito, y no se mide a la vez', () => {
    const existing = new Set<string>(allColorPaths(lightColors));
    const measured = new Set<string>(CONTRAST_REQUIREMENTS.flatMap((r) => [r.fg, r.bg]));

    for (const [path, reason] of Object.entries(CONTRAST_EXEMPT)) {
      expect(existing.has(path)).toBe(true);
      expect(reason?.length ?? 0).toBeGreaterThan(20);
      expect(measured.has(path)).toBe(false);
    }
  });

  it('el borde de control (border.default) se ve y el decorativo (border.subtle) no se exige', () => {
    for (const [, colors] of SCHEMES) {
      expect(
        contrastRatio(colorAt(colors, 'border.default'), colorAt(colors, 'bg.surface')),
      ).toBeGreaterThanOrEqual(3);
      expect(
        contrastRatio(colorAt(colors, 'border.subtle'), colorAt(colors, 'bg.surface')),
      ).toBeLessThan(3);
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

  it('el control negativo detecta un tinte que deja el texto de marca por debajo de 4,5', () => {
    // Un tinte del 100 % del acento deja el texto de marca sobre sí mismo: no hay contraste.
    const broken: ThemeColors = {
      ...lightColors,
      brand: { ...lightColors.brand, tint: 'rgba(6, 96, 122, 1)' },
    };

    expect(
      requirementRatio(broken, {
        fg: 'brand.primary',
        bg: 'brand.tint',
        over: 'bg.surface',
        min: 4.5,
      }),
    ).toBeLessThan(4.5);
  });
});
