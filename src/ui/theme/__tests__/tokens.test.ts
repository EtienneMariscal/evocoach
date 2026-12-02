import { FONT_SOURCES } from '../fonts';
import { darkTheme, lightTheme } from '../themes';
import {
  borderWidth,
  density,
  duration,
  easing,
  fontFace,
  opacity,
  radius,
  size,
  space,
  typography,
  type TypographyRole,
} from '../tokens';

/** Las claves de un objeto anidado como `grupo.clave`, para comparar la forma de dos temas. */
function shapeOf(value: unknown, prefix = ''): string[] {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return [prefix];
  }
  return Object.entries(value).flatMap(([key, child]) =>
    shapeOf(child, prefix === '' ? key : `${prefix}.${key}`),
  );
}

describe('escalas', () => {
  it('el espaciado es la escala de 4 pt del plan (0, 4, 8, 12, 16, 24, 32, 48, 64)', () => {
    expect(Object.values(space)).toEqual([0, 4, 8, 12, 16, 24, 32, 48, 64]);
    expect(Object.keys(space)).toEqual(['0', '1', '2', '3', '4', '5', '6', '7', '8']);
  });

  it('los radios van de menor a mayor y son los del diseño (chip 8, control 12, tarjeta 16, hoja 24)', () => {
    expect(radius.none).toBe(0);
    expect(radius.sm).toBeLessThan(radius.md);
    expect(radius.md).toBeLessThan(radius.lg);
    expect(radius.lg).toBeLessThan(radius.xl);
    expect(radius.xl).toBeLessThan(radius.full);
    expect([radius.sm, radius.md, radius.lg, radius.xl]).toEqual([8, 12, 16, 24]);
  });

  it('la densidad del cliente es la del diseño (margen 20, relleno 20, separación 16) y la del profesional, 16, 16/12 y 12', () => {
    expect(density.client).toEqual({ margin: 20, cardPaddingX: 20, cardPaddingY: 20, cardGap: 16 });
    expect(density.pro).toEqual({ margin: 16, cardPaddingX: 16, cardPaddingY: 12, cardGap: 12 });
  });

  it('el borde reforzado (foco, error) es más grueso que el normal', () => {
    expect(borderWidth.default).toBeGreaterThan(0);
    expect(borderWidth.strong).toBeGreaterThan(borderWidth.default);
  });

  it('el objetivo táctil mínimo es de 48 dp (regla 8 de CLAUDE.md)', () => {
    expect(size.touchTarget.min).toBe(48);
  });

  it('el registro de entreno tiene objetivos táctiles de 56 a 64 dp', () => {
    expect(size.touchTarget.workout).toBe(56);
    expect(size.touchTarget.workoutMax).toBe(64);
    expect(size.touchTarget.workout).toBeGreaterThan(size.touchTarget.min);
  });

  it('las duraciones crecen, el relleno de progreso es el más lento y la curva es la ease-out del diseño', () => {
    expect(duration.press).toBeLessThan(duration.fast);
    expect(duration.fast).toBeLessThan(duration.base);
    expect(duration.base).toBeLessThan(duration.slow);
    expect(duration.slow).toBeLessThan(duration.fill);
    expect(easing.standard).toEqual([0.2, 0.8, 0.2, 1]);
    expect(opacity.disabled).toBeLessThan(opacity.pressed);
    expect(opacity.pressed).toBeLessThan(1);
  });
});

describe('tipografía', () => {
  const roles: TypographyRole[] = [
    'display',
    'numberLarge',
    'title',
    'heading',
    'body',
    'bodyStrong',
    'secondary',
    'label',
    'button',
    'caption',
  ];
  /** Interlineado mínimo (veces el tamaño): los números enormes y los títulos del diseño van más ajustados que el texto. */
  const MIN_LINE_RATIO: Record<TypographyRole, number> = {
    display: 1,
    numberLarge: 1.1,
    title: 1.2,
    heading: 1.25,
    body: 1.25,
    bodyStrong: 1.25,
    secondary: 1.25,
    label: 1.25,
    button: 1.25,
    caption: 1.25,
  };

  it('tiene los diez roles del diseño (los siete del plan más numberLarge, secondary y button)', () => {
    expect(Object.keys(typography).sort()).toEqual([...roles].sort());
  });

  it.each(roles)('%s no recorta: el interlineado nunca baja de su mínimo', (role) => {
    const style = typography[role];

    expect(style.lineHeight / style.fontSize).toBeGreaterThanOrEqual(MIN_LINE_RATIO[role]);
  });

  it('los tamaños y interlineados son los de la escala del diseño', () => {
    const sizes = Object.fromEntries(
      roles.map((role) => [role, [typography[role].fontSize, typography[role].lineHeight]]),
    );

    expect(sizes).toEqual({
      display: [56, 56],
      numberLarge: [40, 44],
      title: [28, 34],
      heading: [20, 26],
      body: [16, 24],
      bodyStrong: [16, 24],
      secondary: [14, 20],
      label: [12, 16],
      button: [16, 20],
      caption: [12, 16],
    });
  });

  it('los títulos y números van en Space Grotesk y el texto en Inter', () => {
    for (const role of ['display', 'numberLarge', 'title', 'heading'] as const) {
      expect(typography[role].fontFamily).toMatch(/^SpaceGrotesk_/);
    }
    for (const role of ['body', 'bodyStrong', 'secondary', 'label', 'button', 'caption'] as const) {
      expect(typography[role].fontFamily).toMatch(/^Inter_/);
    }
  });

  it('ningún rol fija fontWeight: el peso es la cara (en Android, con una fuente propia se sintetizaría encima)', () => {
    for (const role of roles) {
      expect(typography[role]).not.toHaveProperty('fontWeight');
    }
  });

  it('cada cara que usa un rol tiene su fichero de fuente, y no sobra ninguno', () => {
    const used = new Set(roles.map((role) => typography[role].fontFamily));

    expect([...used].sort()).toEqual(Object.keys(FONT_SOURCES).sort());
    expect(Object.values(fontFace).sort()).toEqual(Object.keys(FONT_SOURCES).sort());
    for (const source of Object.values(FONT_SOURCES)) {
      expect(source).toBeDefined();
    }
  });

  it('el texto de cuerpo nunca baja de 14 sp y el pie es el más pequeño', () => {
    expect(typography.body.fontSize).toBeGreaterThanOrEqual(14);
    for (const role of roles) {
      expect(typography.caption.fontSize).toBeLessThanOrEqual(typography[role].fontSize);
    }
  });

  it('el título y el display van de mayor a menor', () => {
    expect(typography.display.fontSize).toBeGreaterThan(typography.title.fontSize);
    expect(typography.title.fontSize).toBeGreaterThan(typography.heading.fontSize);
    expect(typography.heading.fontSize).toBeGreaterThan(typography.body.fontSize);
  });
});

describe('los dos temas', () => {
  it('tienen exactamente la misma forma', () => {
    expect(shapeOf(darkTheme)).toEqual(shapeOf(lightTheme));
  });

  it('se distinguen por el esquema y los colores, y comparten todo lo demás', () => {
    expect(lightTheme.scheme).toBe('light');
    expect(darkTheme.scheme).toBe('dark');
    expect(darkTheme.color).not.toEqual(lightTheme.color);
    expect(darkTheme.space).toBe(lightTheme.space);
    expect(darkTheme.typography).toBe(lightTheme.typography);
    expect(darkTheme.size).toBe(lightTheme.size);
  });

  it('en el oscuro el fondo es más oscuro que el texto, y al revés en el claro', () => {
    expect(lightTheme.color.bg.canvas > lightTheme.color.text.primary).toBe(true);
    expect(darkTheme.color.bg.canvas < darkTheme.color.text.primary).toBe(true);
  });
});
