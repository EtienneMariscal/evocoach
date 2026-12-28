import { screen, within } from '@testing-library/react-native';
import { Dimensions, Platform } from 'react-native';

import { Box, Button, Checkbox, Column, Input, ListItem, RadioOption, Screen, Text } from '..';
import { flat, mockNativeSettings, renderThemed, themeFor } from '../../test-utils';
import { typography, useBarTitleStyle, type TypographyRole } from '../../theme';

const theme = themeFor('light');
const initial = Dimensions.get('window');

/** Como si la persona hubiera elegido ese tamaño de letra en su móvil. */
const withFontScale = (fontScale: number) => {
  Dimensions.set({ window: { ...initial, fontScale } });
};

/** Como si la app corriera en ese sistema. */
const on = (os: typeof Platform.OS, version: number) => {
  jest.replaceProperty(Platform, 'OS', os);
  jest.spyOn(Platform, 'Version', 'get').mockReturnValue(version);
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

describe('el interlineado', () => {
  const lineHeight = () => flat(screen.getByText('Hola').props.style).lineHeight;

  it('en Android lleva el mismo tope que la letra, que React Native no le pone', async () => {
    on('android', 33);
    withFontScale(2);
    await renderThemed(<Text variant="title">Hola</Text>);
    // El sistema lo multiplica por 2: queda en lo mismo que crece la letra.
    expect(lineHeight()).toBeCloseTo((typography.title.lineHeight * theme.maxFontScale.title) / 2);
  });

  it('sigue al tope que se le pida al texto', async () => {
    on('android', 33);
    withFontScale(2);
    await renderThemed(<Text maxFontSizeMultiplier={1.5}>Hola</Text>);
    expect(lineHeight()).toBeCloseTo(typography.body.lineHeight * 0.75);
  });

  it.each([
    ['con la letra por debajo del tope', 'android', 33, 1.2],
    ['desde Android 14, que ya lo hace', 'android', 34, 2],
    ['en iOS, que ya lo hace', 'ios', 18, 2],
  ] as const)('no se toca %s', async (_name, os, version, fontScale) => {
    on(os, version);
    withFontScale(fontScale);
    await renderThemed(<Text variant="title">Hola</Text>);
    expect(lineHeight()).toBe(typography.title.lineHeight);
  });
});

describe('una palabra que no cabe', () => {
  it.each([
    [1, 'none'],
    [1.3, 'none'],
    [1.5, 'normal'],
    [2, 'normal'],
  ])('con la letra a %s×, los guiones están en «%s»', async (fontScale, frequency) => {
    withFontScale(fontScale);
    await renderThemed(<Text>Consentimiento</Text>);
    expect(screen.getByText('Consentimiento').props.android_hyphenationFrequency).toBe(frequency);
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
    // Ni un `flexShrink` de más: con él, Yoga ignora el ancho pedido y la fila no salta de línea.
    expect(flat(screen.getByTestId('field').props.style)).toEqual({
      flexGrow: 1,
      flexBasis: theme.size.column.field * fontScale,
      maxWidth: '100%',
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
    const main = flat(screen.getByRole('button', { name: 'Marta Ruiz' }).props.style);
    expect(main.flexShrink).toBeUndefined();
    expect(main).toMatchObject({
      flexGrow: 1,
      maxWidth: '100%',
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

  it('desde Android 14, donde los renglones crecen menos, el recuadro ya mide lo que uno', async () => {
    on('android', 34);
    withFontScale(2);
    await renderThemed(
      <Checkbox testID="check" label="Hecha" checked onCheckedChange={() => undefined} />,
    );
    expect(box('check-box')).toMatchObject({ height: 36, marginTop: 0 });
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
    await renderThemed(<Button oneLine label="Guardar los cambios" onPress={() => undefined} />);
    expect(label().props).toMatchObject({
      numberOfLines: 1,
      maxFontSizeMultiplier: theme.maxFixedScale.bar,
      adjustsFontSizeToFit: true,
    });
    // Al encoger para caber no baja de su tamaño normal.
    expect(Number(label().props.minimumFontScale) * theme.maxFixedScale.bar).toBeCloseTo(1);
  });
});

describe('el campo', () => {
  it('sin otro nombre, enlaza con su etiqueta visible', async () => {
    await renderThemed(<Input label="RPE" />);
    const id = screen.getByLabelText('RPE').props.accessibilityLabelledBy as unknown;
    expect(id).toBeTruthy();
    expect(screen.getByText('RPE').props.nativeID).toBe(id);
  });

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
  function Probe({ title }: { title?: string }) {
    const { fontSize, lineHeight, fontFamily } = useBarTitleStyle(title);
    return <Text testID="probe">{JSON.stringify({ fontSize, lineHeight, fontFamily })}</Text>;
  }
  /** Cuánto crece el título en total: lo que se descuenta aquí por lo que luego pone el sistema. */
  const growth = async (fontScale: number, title?: string, width = 320) => {
    Dimensions.set({ window: { ...initial, width, fontScale } });
    await renderThemed(<Probe {...(title === undefined ? undefined : { title })} />);
    const style = JSON.parse(String(screen.getByTestId('probe').props.children)) as {
      fontSize: number;
      lineHeight: number;
      fontFamily: string;
    };
    const { heading } = typography;
    expect(style.fontFamily).toBe(heading.fontFamily);
    expect(style.lineHeight / style.fontSize).toBeCloseTo(heading.lineHeight / heading.fontSize);
    return (style.fontSize / heading.fontSize) * fontScale;
  };

  it.each([
    [0.85, 0.85],
    [1, 1],
    [1.3, 1.3],
    [2, 1.3],
  ])('con la letra a %s× crece %s×', async (fontScale, expected) => {
    expect(await growth(fontScale)).toBeCloseTo(expected);
    expect(await growth(fontScale, 'Ajustes')).toBeCloseTo(expected);
  });

  it('si es largo, crece solo hasta donde cabe entero', async () => {
    const some = await growth(2, 'Nuevo cuestionario');
    expect(some).toBeGreaterThan(1);
    expect(some).toBeLessThan(1.3);
    // En una pantalla más ancha cabe más grande.
    expect(await growth(2, 'Nuevo cuestionario', 411)).toBeCloseTo(1.3);
  });

  it('aunque no quepa ni así, no baja de su tamaño normal', async () => {
    expect(await growth(2, 'Volumen de invierno, segunda fase')).toBeCloseTo(1);
  });
});
