import { screen, within } from '@testing-library/react-native';
import { Dimensions } from 'react-native';

import { Box, Button, Checkbox, Column, Input, ListItem, RadioOption, Screen, Text } from '..';
import { flat, mockNativeSettings, renderThemed, themeFor } from '../../test-utils';
import { typography, useBarTextStyle, type TypographyRole } from '../../theme';

const theme = themeFor('light');
const initial = Dimensions.get('window');

/** Como si la persona hubiera elegido ese tamaño de letra en su móvil. */
const withFontScale = (fontScale: number) => {
  Dimensions.set({ window: { ...initial, fontScale } });
};

beforeEach(() => {
  mockNativeSettings();
});
afterEach(() => {
  jest.restoreAllMocks();
  Dimensions.set({ window: initial });
});

describe('cuánto crece un texto', () => {
  it.each(Object.keys(typography) as TypographyRole[])(
    '%s crece hasta el tope de su rol',
    async (variant) => {
      await renderThemed(<Text variant={variant}>Hola</Text>);
      expect(screen.getByText('Hola').props.maxFontSizeMultiplier).toBe(
        theme.maxFontScale[variant],
      );
    },
  );

  it('el texto de leer llega al doble y ninguno, ni el ya grande, se queda sin crecer', () => {
    for (const role of ['body', 'bodyStrong', 'secondary', 'label', 'button', 'caption'] as const) {
      expect(theme.maxFontScale[role]).toBe(2);
    }
    for (const limit of Object.values(theme.maxFontScale)) {
      expect(limit).toBeGreaterThan(1);
    }
  });

  it('con la letra al máximo un texto que era mayor nunca acaba siendo menor que otro', () => {
    const largest = (role: TypographyRole) => typography[role].fontSize * theme.maxFontScale[role];
    const order = ['caption', 'secondary', 'body', 'heading', 'title', 'numberLarge', 'display'];
    const sizes = (order as TypographyRole[]).map(largest);
    expect(sizes).toEqual([...sizes].sort((a, b) => a - b));
  });
});

describe('las filas', () => {
  it.each([1, 2])('con la letra a %s×, cada hueco pide ese ancho', async (fontScale) => {
    withFontScale(fontScale);
    await renderThemed(
      <Box row wrap>
        <Column min="field" testID="field">
          <Text>Carga</Text>
        </Column>
        <Column min="text" testID="text">
          <Text>Adherencia media</Text>
        </Column>
      </Box>,
    );
    expect(flat(screen.getByTestId('field').props.style)).toEqual({
      flexGrow: 1,
      flexShrink: 1,
      flexBasis: theme.size.column.field * fontScale,
    });
    expect(flat(screen.getByTestId('text').props.style).flexBasis).toBe(
      theme.size.column.text * fontScale,
    );
  });

  it('una fila con su control aparte lo baja a la línea siguiente si no caben los dos', async () => {
    withFontScale(2);
    await renderThemed(
      <ListItem
        testID="row"
        title="Marta Ruiz"
        onPress={() => undefined}
        action={<Button label="Desvincular" onPress={() => undefined} />}
      />,
    );
    expect(flat(screen.getByTestId('row').props.style)).toMatchObject({
      flexWrap: 'wrap',
      justifyContent: 'flex-end',
    });
    expect(flat(screen.getByRole('button', { name: 'Marta Ruiz' }).props.style)).toMatchObject({
      flexGrow: 1,
      flexShrink: 1,
      // El texto y el relleno de los lados.
      flexBasis: theme.size.column.text * 2 + 2 * theme.space[4],
    });
  });

  it('una fila con algo a la derecha también', async () => {
    await renderThemed(
      <ListItem testID="row" title="28 de diciembre" trailing={<Text>71</Text>} />,
    );
    expect(flat(screen.getByTestId('row').props.style).flexWrap).toBe('wrap');
  });
});

describe('las casillas y las opciones', () => {
  const box = (id: string) =>
    flat(screen.getByTestId(id, { includeHiddenElements: true }).props.style);

  it.each([
    { fontScale: 1, side: 24, marginTop: 0 },
    { fontScale: 1.5, side: 36, marginTop: 0 },
    // El recuadro deja de crecer antes que el texto y se centra con su primera línea (48 de alto).
    { fontScale: 2, side: 36, marginTop: 6 },
  ])('con la letra a $fontScale×, el recuadro mide $side', async ({ fontScale, ...expected }) => {
    withFontScale(fontScale);
    await renderThemed(
      <>
        <Checkbox testID="check" label="Hecha" checked onCheckedChange={() => undefined} />
        <RadioOption testID="radio" label="Peso" selected onSelect={() => undefined} />
      </>,
    );
    const { side, marginTop } = expected;
    expect(box('check-box')).toMatchObject({ width: side, height: side, marginTop });
    expect(box('radio-circle')).toMatchObject({ width: side, height: side, marginTop });
    expect(box('radio-dot')).toMatchObject({ width: (side * 16) / 24, height: (side * 16) / 24 });
  });

  it('la marca crece lo mismo que su recuadro: si creciera más, no cabría y no se vería', async () => {
    await renderThemed(
      <Checkbox testID="check" label="Hecha" checked onCheckedChange={() => undefined} />,
    );
    expect(screen.getByText('✓', { includeHiddenElements: true }).props.maxFontSizeMultiplier).toBe(
      theme.maxFixedScale.control,
    );
  });
});

describe('el botón', () => {
  const label = () => within(screen.getByRole('button')).getByText('Guardar los cambios');

  it('con el texto en dos líneas, las centra, y el texto cede sitio a lo que lleva al lado', async () => {
    await renderThemed(<Button label="Guardar los cambios" onPress={() => undefined} />);
    expect(flat(label().props.style).textAlign).toBe('center');
    expect(label().props.numberOfLines).toBeUndefined();
    expect(flat(label().parent?.props.style).flexShrink).toBe(1);
  });

  it('en una cabecera, de alto fijo, se queda en una línea y crece menos', async () => {
    await renderThemed(<Button inBar label="Guardar los cambios" onPress={() => undefined} />);
    expect(label().props).toMatchObject({
      numberOfLines: 1,
      maxFontSizeMultiplier: theme.maxFixedScale.bar,
    });
  });
});

describe('el campo', () => {
  it('puede decir en voz alta más que su etiqueta', async () => {
    await renderThemed(<Input label="RPE" accessibilityLabel="RPE, serie 2 de Sentadilla" />);
    const field = screen.getByLabelText('RPE, serie 2 de Sentadilla');
    // Con la etiqueta visible enlazada, Android leería esa y no el nombre completo.
    expect(field.props.accessibilityLabelledBy).toBeUndefined();
    expect(screen.getByText('RPE')).toBeTruthy();
  });
});

describe('la pantalla sin scroll propio', () => {
  const body = () => flat(screen.getByText('contenido').parent?.props.style);

  it('mide lo que queda libre, para que el final de su lista no acabe bajo la barra del sistema', async () => {
    await renderThemed(
      <Screen scroll={false}>
        <Text>contenido</Text>
      </Screen>,
    );
    expect(body()).toMatchObject({ flex: 1 });
  });

  it('con scroll crece con lo que lleva dentro', async () => {
    await renderThemed(
      <Screen>
        <Text>contenido</Text>
      </Screen>,
    );
    expect(body().flex).toBeUndefined();
    expect(body().flexGrow).toBe(1);
  });
});

describe('el título de una cabecera', () => {
  function Probe() {
    const { fontSize, lineHeight, fontFamily } = useBarTextStyle('heading');
    return <Text testID="probe">{JSON.stringify({ fontSize, lineHeight, fontFamily })}</Text>;
  }

  it.each([
    { fontScale: 0.85, factor: 1 },
    { fontScale: 1.3, factor: 1 },
    { fontScale: 2, factor: 0.65 },
  ])(
    'con la letra a $fontScale× se descuenta lo que pasa del tope',
    async ({ fontScale, factor }) => {
      withFontScale(fontScale);
      await renderThemed(<Probe />);
      const style = JSON.parse(String(screen.getByTestId('probe').props.children)) as {
        fontSize: number;
        lineHeight: number;
        fontFamily: string;
      };
      expect(style.fontSize).toBeCloseTo(typography.heading.fontSize * factor);
      expect(style.lineHeight).toBeCloseTo(typography.heading.lineHeight * factor);
      expect(style.fontFamily).toBe(typography.heading.fontFamily);
    },
  );
});
