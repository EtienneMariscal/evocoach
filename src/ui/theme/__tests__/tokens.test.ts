import { darkTheme, lightTheme } from '../themes';
import {
  borderWidth,
  duration,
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

  it('los radios van de menor a mayor', () => {
    expect(radius.none).toBe(0);
    expect(radius.sm).toBeLessThan(radius.md);
    expect(radius.md).toBeLessThan(radius.lg);
    expect(radius.lg).toBeLessThan(radius.full);
  });

  it('el borde reforzado (foco, error) es más grueso que el normal', () => {
    expect(borderWidth.default).toBeGreaterThan(0);
    expect(borderWidth.strong).toBeGreaterThan(borderWidth.default);
  });

  it('el objetivo táctil mínimo es de 48 dp (regla 8 de CLAUDE.md)', () => {
    expect(size.touchTarget.min).toBe(48);
  });

  it('las duraciones crecen y el desactivado se nota', () => {
    expect(duration.fast).toBeLessThan(duration.base);
    expect(duration.base).toBeLessThan(duration.slow);
    expect(opacity.disabled).toBeLessThan(opacity.pressed);
    expect(opacity.pressed).toBeLessThan(1);
  });
});

describe('tipografía', () => {
  const roles: TypographyRole[] = [
    'display',
    'title',
    'heading',
    'body',
    'bodyStrong',
    'label',
    'caption',
  ];

  it('tiene los siete roles del plan', () => {
    expect(Object.keys(typography).sort()).toEqual([...roles].sort());
  });

  it.each(roles)('%s deja interlineado de sobra (al menos 1,25 veces el tamaño)', (role) => {
    const style = typography[role];

    expect(style.lineHeight / style.fontSize).toBeGreaterThanOrEqual(1.25);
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
