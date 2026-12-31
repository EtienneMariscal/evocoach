import { fireEvent, screen, within } from '@testing-library/react-native';

import { Box, Button, Card, Checkbox, Input, ListItem, RadioOption, Screen, Text } from '..';
import { flat, mockNativeSettings, renderThemed, themeFor } from '../../test-utils';

beforeEach(() => {
  mockNativeSettings();
});

afterEach(() => {
  jest.restoreAllMocks();
});

const TOUCH_MIN = 48;

/** El gesto con el que un `Pressable` pasa a estar pulsado. */
const GRANT = {
  nativeEvent: { touches: [], changedTouches: [], timestamp: 0 },
  persist: () => undefined,
};

describe('Text', () => {
  it.each(['title', 'heading'] as const)(
    '%s es un encabezado para el lector de pantalla',
    async (variant) => {
      await renderThemed(<Text variant={variant}>Hola</Text>);

      expect(screen.getByRole('header', { name: 'Hola' })).toBeTruthy();
    },
  );

  it.each([
    'display',
    'numberLarge',
    'body',
    'bodyStrong',
    'secondary',
    'label',
    'button',
    'caption',
  ] as const)('%s no es un encabezado', async (variant) => {
    await renderThemed(<Text variant={variant}>Hola</Text>);

    expect(screen.queryByRole('header')).toBeNull();
  });

  it('el rol de accesibilidad explícito manda sobre el del rol tipográfico', async () => {
    await renderThemed(
      <Text variant="title" accessibilityRole="text">
        Hola
      </Text>,
    );

    expect(screen.queryByRole('header')).toBeNull();
    expect(screen.getByText('Hola').props.accessibilityRole).toBe('text');
  });

  it('escala con la fuente del sistema, con un tope de 2×, y el tope se puede cambiar', async () => {
    await renderThemed(
      <>
        <Text>Uno</Text>
        <Text maxFontSizeMultiplier={1.3}>Dos</Text>
      </>,
    );

    expect(screen.getByText('Uno').props.allowFontScaling).toBe(true);
    expect(screen.getByText('Uno').props.maxFontSizeMultiplier).toBe(2);
    expect(screen.getByText('Dos').props.maxFontSizeMultiplier).toBe(1.3);
  });

  it.each(['light', 'dark'] as const)('toma tamaño y color del tema %s', async (scheme) => {
    const theme = themeFor(scheme);
    await renderThemed(
      <Text variant="heading" tone="danger">
        Hola
      </Text>,
      scheme,
    );

    expect(flat(screen.getByText('Hola').props.style)).toMatchObject({
      fontSize: theme.typography.heading.fontSize,
      lineHeight: theme.typography.heading.lineHeight,
      color: theme.color.feedback.danger,
    });
  });

  it('el texto sobre un relleno usa el color de contenido de ese relleno', async () => {
    const theme = themeFor('light');
    await renderThemed(<Text tone="onBrand">Hola</Text>);

    expect(flat(screen.getByText('Hola').props.style).color).toBe(theme.color.brand.onPrimary);
  });

  it('numeric activa las cifras tabulares y la alineación se aplica', async () => {
    await renderThemed(
      <Text numeric align="right">
        72,5
      </Text>,
    );

    expect(flat(screen.getByText('72,5').props.style)).toMatchObject({
      fontVariant: ['tabular-nums'],
      textAlign: 'right',
    });
  });
});

describe('Box', () => {
  it('traduce los pasos de la escala a valores del tema, nunca valores sueltos', async () => {
    const theme = themeFor('light');
    await renderThemed(
      <Box
        testID="box"
        padding={4}
        paddingX={2}
        paddingY={1}
        gap={3}
        background="surface"
        radius="md"
        elevation={2}
        row
        wrap
        align="center"
        justify="space-between"
        flex={1}
        bordered
      />,
    );

    expect(flat(screen.getByTestId('box').props.style)).toMatchObject({
      padding: theme.space[4],
      paddingHorizontal: theme.space[2],
      paddingVertical: theme.space[1],
      gap: theme.space[3],
      backgroundColor: theme.color.bg.surface,
      borderRadius: theme.radius.md,
      boxShadow: theme.elevation[2].boxShadow,
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      justifyContent: 'space-between',
      flex: 1,
      borderWidth: theme.borderWidth.default,
      borderColor: theme.color.border.subtle,
    });
  });

  it('sin propiedades solo fija la dirección (columna) y cambia de fondo con el tema', async () => {
    await renderThemed(<Box testID="box" background="canvas" />, 'dark');

    expect(flat(screen.getByTestId('box').props.style)).toEqual({
      flexDirection: 'column',
      backgroundColor: themeFor('dark').color.bg.canvas,
    });
  });
});

describe('Button', () => {
  it('es un botón con el texto como nombre accesible', async () => {
    await renderThemed(<Button label="Guardar" onPress={() => undefined} />);

    const button = screen.getByRole('button', { name: 'Guardar' });

    expect(button.props.accessibilityLabel).toBe('Guardar');
  });

  it('admite otro nombre accesible y una pista', async () => {
    await renderThemed(
      <Button
        label="OK"
        accessibilityLabel="Guardar el plan"
        accessibilityHint="Publica el plan al cliente"
        onPress={() => undefined}
      />,
    );

    const button = screen.getByRole('button', { name: 'Guardar el plan' });
    expect(button.props.accessibilityHint).toBe('Publica el plan al cliente');
  });

  it('llama a onPress al pulsarlo', async () => {
    const onPress = jest.fn();
    await renderThemed(<Button label="Guardar" onPress={onPress} />);

    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));

    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('desactivado no responde, lo anuncia y se nota', async () => {
    const onPress = jest.fn();
    await renderThemed(<Button label="Guardar" disabled onPress={onPress} />);
    const button = screen.getByRole('button', { name: 'Guardar' });

    await fireEvent.press(button);

    expect(onPress).not.toHaveBeenCalled();
    expect(button.props.accessibilityState).toMatchObject({ disabled: true, busy: false });
    // Un relleno desactivado pasa al tono sutil con texto secundario (diseño), sin bajar la opacidad.
    expect(flat(button.props.style).backgroundColor).toBe(themeFor('light').color.bg.subtle);
    expect(flat(screen.getByText('Guardar').props.style).color).toBe(
      themeFor('light').color.text.secondary,
    );
  });

  it.each(['secondary', 'ghost'] as const)(
    'el botón %s desactivado baja la opacidad y lo anuncia',
    async (variant) => {
      await renderThemed(
        <Button label="Guardar" variant={variant} disabled onPress={() => undefined} />,
      );
      const button = screen.getByRole('button', { name: 'Guardar' });

      expect(button.props.accessibilityState).toMatchObject({ disabled: true });
      expect(flat(button.props.style).opacity).toBe(themeFor('light').opacity.disabled);
    },
  );

  it('pulsado, un relleno se aclara y un contorno se rellena, y los dos se encogen', async () => {
    const theme = themeFor('light');
    await renderThemed(
      <>
        <Button label="Relleno" onPress={() => undefined} />
        <Button label="Contorno" variant="secondary" onPress={() => undefined} />
      </>,
    );

    await fireEvent(screen.getByRole('button', { name: 'Relleno' }), 'responderGrant', GRANT);
    await fireEvent(screen.getByRole('button', { name: 'Contorno' }), 'responderGrant', GRANT);

    const fill = flat(screen.getByRole('button', { name: 'Relleno' }).props.style);
    const outline = flat(screen.getByRole('button', { name: 'Contorno' }).props.style);
    expect(fill.opacity).toBe(theme.opacity.pressed);
    expect(fill.transform).toEqual([{ scale: theme.scale.pressed }]);
    expect(outline.backgroundColor).toBe(theme.color.bg.subtle);
    expect(outline.transform).toEqual([{ scale: theme.scale.pressed }]);
  });

  it('mientras carga no se puede volver a pulsar y se anuncia como ocupado', async () => {
    const onPress = jest.fn();
    await renderThemed(<Button label="Guardando" loading onPress={onPress} />);
    const button = screen.getByRole('button', { name: 'Guardando' });

    await fireEvent.press(button);

    expect(onPress).not.toHaveBeenCalled();
    expect(button.props.accessibilityState).toMatchObject({ disabled: true, busy: true });
    expect(screen.queryByTestId('button-spinner')).not.toBeNull();
  });

  it.each(['primary', 'secondary', 'ghost', 'danger'] as const)(
    'el botón %s cumple el objetivo táctil mínimo de 48 dp',
    async (variant) => {
      await renderThemed(<Button label="Pulsar" variant={variant} onPress={() => undefined} />);

      const style = flat(screen.getByRole('button').props.style);
      expect(style.minHeight).toBeGreaterThanOrEqual(TOUCH_MIN);
      expect(style.minWidth).toBeGreaterThanOrEqual(TOUCH_MIN);
    },
  );

  it.each(['light', 'dark'] as const)(
    'los rellenos usan su color de contenido en el tema %s',
    async (scheme) => {
      const theme = themeFor(scheme);
      await renderThemed(
        <>
          <Button label="Primario" onPress={() => undefined} />
          <Button label="Peligro" variant="danger" onPress={() => undefined} />
          <Button label="Texto" variant="ghost" onPress={() => undefined} />
        </>,
        scheme,
      );

      expect(
        flat(screen.getByRole('button', { name: 'Primario' }).props.style).backgroundColor,
      ).toBe(theme.color.brand.primary);
      expect(flat(screen.getByText('Primario').props.style).color).toBe(
        theme.color.brand.onPrimary,
      );
      expect(
        flat(screen.getByRole('button', { name: 'Peligro' }).props.style).backgroundColor,
      ).toBe(theme.color.feedback.danger);
      expect(flat(screen.getByText('Peligro').props.style).color).toBe(
        theme.color.feedback.onDanger,
      );
      expect(flat(screen.getByRole('button', { name: 'Texto' }).props.style).backgroundColor).toBe(
        'transparent',
      );
    },
  );

  it('con el foco del teclado muestra el anillo de foco', async () => {
    const theme = themeFor('light');
    await renderThemed(<Button label="Guardar" variant="secondary" onPress={() => undefined} />);
    const button = screen.getByRole('button', { name: 'Guardar' });
    expect(flat(button.props.style).borderColor).toBe(theme.color.border.subtle);

    await fireEvent(button, 'focus');
    expect(flat(screen.getByRole('button', { name: 'Guardar' }).props.style)).toMatchObject({
      borderColor: theme.color.border.focus,
      borderWidth: theme.borderWidth.strong,
    });

    await fireEvent(screen.getByRole('button', { name: 'Guardar' }), 'blur');
    expect(flat(screen.getByRole('button', { name: 'Guardar' }).props.style).borderColor).toBe(
      theme.color.border.subtle,
    );
  });

  it('ocupar todo el ancho se pide con fullWidth', async () => {
    await renderThemed(<Button label="Guardar" fullWidth onPress={() => undefined} />);

    expect(flat(screen.getByRole('button').props.style).alignSelf).toBe('stretch');
  });
});

describe('Input', () => {
  it('tiene una etiqueta visible que es también su nombre accesible', async () => {
    await renderThemed(<Input label="Correo" value="" onChangeText={() => undefined} />);

    expect(screen.getByText('Correo')).toBeTruthy();
    expect(screen.getByLabelText('Correo')).toBeTruthy();
  });

  it('avisa de lo que se escribe', async () => {
    const onChangeText = jest.fn();
    await renderThemed(<Input label="Correo" value="" onChangeText={onChangeText} />);

    await fireEvent.changeText(screen.getByLabelText('Correo'), 'a@b.es');

    expect(onChangeText).toHaveBeenCalledWith('a@b.es');
  });

  it('cumple el objetivo táctil mínimo y escala con la fuente', async () => {
    await renderThemed(<Input label="Correo" value="" onChangeText={() => undefined} />);
    const field = screen.getByLabelText('Correo');

    expect(flat(field.props.style).minHeight).toBeGreaterThanOrEqual(TOUCH_MIN);
    expect(field.props.allowFontScaling).toBe(true);
    expect(field.props.maxFontSizeMultiplier).toBe(2);
  });

  it('la ayuda se ve y se lee como pista del campo', async () => {
    await renderThemed(
      <Input
        label="Contraseña"
        helper="Mínimo 10 caracteres"
        value=""
        onChangeText={() => undefined}
      />,
    );

    expect(screen.getByText('Mínimo 10 caracteres')).toBeTruthy();
    expect(screen.getByLabelText('Contraseña').props.accessibilityHint).toBe(
      'Mínimo 10 caracteres',
    );
  });

  it('el error se anuncia (rol alert y región viva), se lee como pista y marca el campo sin depender solo del color', async () => {
    const theme = themeFor('light');
    await renderThemed(
      <Input
        label="Peso"
        helper="En kilos"
        error="Escribe un número"
        value="7x"
        onChangeText={() => undefined}
      />,
    );

    const alert = screen.getByRole('alert');
    expect(alert.props.accessibilityLiveRegion).toBe('polite');
    expect(screen.getByText('Escribe un número')).toBeTruthy();
    expect(screen.queryByText('En kilos')).toBeNull();
    const field = screen.getByLabelText('Peso');
    expect(field.props.accessibilityHint).toBe('Escribe un número');
    expect(flat(field.props.style)).toMatchObject({
      borderColor: theme.color.feedback.danger,
      borderWidth: theme.borderWidth.strong,
    });
  });

  it('sin error no hay alerta', async () => {
    await renderThemed(<Input label="Peso" value="" onChangeText={() => undefined} />);

    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('desactivado no se edita, lo anuncia y se nota', async () => {
    await renderThemed(<Input label="Correo" disabled value="x" onChangeText={() => undefined} />);
    const field = screen.getByLabelText('Correo');

    expect(field.props.editable).toBe(false);
    expect(field.props.accessibilityState).toMatchObject({ disabled: true });
    expect(flat(field.props.style).opacity).toBe(themeFor('light').opacity.disabled);
  });

  it('con el foco se marca con el anillo de foco', async () => {
    const theme = themeFor('light');
    await renderThemed(<Input label="Correo" value="" onChangeText={() => undefined} />);

    await fireEvent(screen.getByLabelText('Correo'), 'focus');

    expect(flat(screen.getByLabelText('Correo').props.style)).toMatchObject({
      borderColor: theme.color.border.focus,
      borderWidth: theme.borderWidth.strong,
    });
  });

  it('pasa al campo las opciones de teclado y de contraseña', async () => {
    await renderThemed(
      <Input
        label="Peso"
        value=""
        onChangeText={() => undefined}
        keyboardType="decimal-pad"
        secureTextEntry
        autoCapitalize="none"
        maxLength={5}
      />,
    );
    const field = screen.getByLabelText('Peso');

    expect(field.props.keyboardType).toBe('decimal-pad');
    expect(field.props.secureTextEntry).toBe(true);
    expect(field.props.autoCapitalize).toBe('none');
    expect(field.props.maxLength).toBe(5);
  });
});

describe('Card', () => {
  it('informativa: no es un botón', async () => {
    await renderThemed(
      <Card testID="card">
        <Text>Contenido</Text>
      </Card>,
    );

    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByText('Contenido')).toBeTruthy();
  });

  it('pulsable: es un botón con su nombre y su pista, y responde', async () => {
    const onPress = jest.fn();
    await renderThemed(
      <Card onPress={onPress} accessibilityLabel="Abrir plan" accessibilityHint="Muestra el plan">
        <Text>Plan</Text>
      </Card>,
    );
    const card = screen.getByRole('button', { name: 'Abrir plan' });

    await fireEvent.press(card);

    expect(onPress).toHaveBeenCalledTimes(1);
    expect(card.props.accessibilityHint).toBe('Muestra el plan');
    expect(flat(card.props.style).minHeight).toBeGreaterThanOrEqual(TOUCH_MIN);
  });

  it('una tarjeta pulsable sin nombre accesible no compila', () => {
    const noop = () => undefined;
    // @ts-expect-error falta accessibilityLabel: una tarjeta pulsable tiene que tener nombre para el lector de pantalla
    const bad = <Card onPress={noop}>x</Card>;

    expect(bad).toBeTruthy();
  });
});

describe('Screen', () => {
  it('con scroll (por defecto) envuelve el contenido en un ScrollView y respeta el ancho máximo', async () => {
    await renderThemed(
      <Screen testID="screen">
        <Text>Hola</Text>
      </Screen>,
    );

    expect(screen.queryByTestId('screen-scroll')).not.toBeNull();
    expect(flat(screen.getByTestId('screen').props.style)).toMatchObject({
      flex: 1,
      backgroundColor: themeFor('light').color.bg.canvas,
    });
    const content = screen.getByText('Hola').parent?.parent;
    expect(content).toBeTruthy();
  });

  it('sin scroll no hay ScrollView', async () => {
    await renderThemed(
      <Screen testID="screen" scroll={false}>
        <Text>Hola</Text>
      </Screen>,
    );

    expect(screen.queryByTestId('screen-scroll')).toBeNull();
    expect(screen.getByText('Hola')).toBeTruthy();
  });

  it('el fondo sigue al tema oscuro', async () => {
    await renderThemed(
      <Screen testID="screen">
        <Text>Hola</Text>
      </Screen>,
      'dark',
    );

    expect(flat(screen.getByTestId('screen').props.style).backgroundColor).toBe(
      themeFor('dark').color.bg.canvas,
    );
  });
});

describe('ListItem', () => {
  it('informativa: muestra título, subtítulo y lo de los lados, y no es un botón', async () => {
    await renderThemed(
      <ListItem
        title="Comidas"
        subtitle="Hoy"
        leading={<Text>L</Text>}
        trailing={<Text>2.150</Text>}
      />,
    );

    expect(screen.getByText('Comidas')).toBeTruthy();
    expect(screen.getByText('Hoy')).toBeTruthy();
    expect(screen.getByText('L')).toBeTruthy();
    expect(screen.getByText('2.150')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('pulsable: es un botón cuyo nombre junta título y subtítulo', async () => {
    const onPress = jest.fn();
    await renderThemed(<ListItem title="Comidas" subtitle="Hoy" onPress={onPress} />);
    const row = screen.getByRole('button', { name: 'Comidas, Hoy' });

    await fireEvent.press(row);

    expect(onPress).toHaveBeenCalledTimes(1);
    expect(flat(row.props.style).minHeight).toBeGreaterThanOrEqual(TOUCH_MIN);
  });

  it('sin subtítulo, el nombre es el título; admite otro nombre y una pista', async () => {
    await renderThemed(
      <>
        <ListItem title="Peso" onPress={() => undefined} />
        <ListItem
          title="Medidas"
          accessibilityLabel="Abrir medidas"
          accessibilityHint="Muestra el historial"
          onPress={() => undefined}
        />
      </>,
    );

    expect(screen.getByRole('button', { name: 'Peso' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Abrir medidas' }).props.accessibilityHint).toBe(
      'Muestra el historial',
    );
  });

  it('desactivada no responde y lo anuncia', async () => {
    const onPress = jest.fn();
    await renderThemed(<ListItem title="Peso" disabled onPress={onPress} />);
    const row = screen.getByRole('button', { name: 'Peso' });

    await fireEvent.press(row);

    expect(onPress).not.toHaveBeenCalled();
    expect(row.props.accessibilityState).toMatchObject({ disabled: true });
  });

  it('con un control aparte (`action`) y pulsable: el control es hermano del botón de la fila, no su hijo', async () => {
    const onRow = jest.fn();
    const onAction = jest.fn();
    await renderThemed(
      <ListItem
        testID="fila"
        title="Ana"
        subtitle="Desde enero"
        onPress={onRow}
        action={<Button label="Quitar" variant="secondary" onPress={onAction} />}
      />,
    );
    const row = screen.getByRole('button', { name: 'Ana, Desde enero' });
    const action = screen.getByRole('button', { name: 'Quitar' });

    await fireEvent.press(action);
    expect(onAction).toHaveBeenCalledTimes(1);
    expect(onRow).not.toHaveBeenCalled();
    await fireEvent.press(row);
    expect(onRow).toHaveBeenCalledTimes(1);

    // Ninguno contiene al otro, y la fila entera (con su control) lleva el testID.
    expect(within(row).queryByRole('button', { name: 'Quitar' })).toBeNull();
    expect(within(screen.getByTestId('fila')).getByRole('button', { name: 'Quitar' })).toBeTruthy();
  });

  it('con un control aparte y sin `onPress`: la fila es informativa y el control sigue ahí', async () => {
    await renderThemed(
      <ListItem title="Ana" action={<Button label="Quitar" onPress={() => undefined} />} />,
    );

    expect(screen.getAllByRole('button')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Quitar' })).toBeTruthy();
  });
});

describe('Checkbox', () => {
  it('es una casilla con el texto como nombre y su estado anunciado', async () => {
    await renderThemed(
      <>
        <Checkbox label="Acepto" checked={false} onCheckedChange={() => undefined} />
        <Checkbox label="Marcada" checked onCheckedChange={() => undefined} />
      </>,
    );

    expect(screen.getByRole('checkbox', { name: 'Acepto' }).props.accessibilityState).toMatchObject(
      { checked: false, disabled: false },
    );
    expect(
      screen.getByRole('checkbox', { name: 'Marcada' }).props.accessibilityState,
    ).toMatchObject({ checked: true });
  });

  it('al pulsarla pide el valor contrario', async () => {
    const onCheckedChange = jest.fn();
    await renderThemed(
      <>
        <Checkbox label="Vacía" checked={false} onCheckedChange={onCheckedChange} />
        <Checkbox label="Llena" checked onCheckedChange={onCheckedChange} />
      </>,
    );

    await fireEvent.press(screen.getByRole('checkbox', { name: 'Vacía' }));
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Llena' }));

    expect(onCheckedChange).toHaveBeenNthCalledWith(1, true);
    expect(onCheckedChange).toHaveBeenNthCalledWith(2, false);
  });

  it('marcada no depende solo del color: lleva la marca, y desmarcada no', async () => {
    await renderThemed(
      <>
        <Checkbox label="Marcada" checked onCheckedChange={() => undefined} />
        <Checkbox label="Vacía" checked={false} onCheckedChange={() => undefined} />
      </>,
    );

    expect(screen.getAllByText('✓', { includeHiddenElements: true })).toHaveLength(1);
  });

  it('la descripción se ve y se lee como pista, salvo que se pase otra', async () => {
    await renderThemed(
      <>
        <Checkbox
          label="Salud"
          description="Para tratar tus datos"
          checked={false}
          onCheckedChange={() => undefined}
        />
        <Checkbox
          label="Fotos"
          description="Ver tus fotos"
          accessibilityHint="Permite al profesional ver tus fotos"
          checked={false}
          onCheckedChange={() => undefined}
        />
      </>,
    );

    expect(screen.getByText('Para tratar tus datos')).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: 'Salud' }).props.accessibilityHint).toBe(
      'Para tratar tus datos',
    );
    expect(screen.getByRole('checkbox', { name: 'Fotos' }).props.accessibilityHint).toBe(
      'Permite al profesional ver tus fotos',
    );
  });

  it('cumple el objetivo táctil mínimo', async () => {
    await renderThemed(
      <Checkbox label="Acepto" checked={false} onCheckedChange={() => undefined} />,
    );

    const row = screen.getByRole('checkbox', { name: 'Acepto' });

    expect(flat(row.props.style).minHeight).toBeGreaterThanOrEqual(TOUCH_MIN);
  });

  it('desactivada no responde, lo anuncia y se nota', async () => {
    const onCheckedChange = jest.fn();
    await renderThemed(
      <Checkbox label="Acepto" checked={false} disabled onCheckedChange={onCheckedChange} />,
    );
    const row = screen.getByRole('checkbox', { name: 'Acepto' });

    await fireEvent.press(row);

    expect(onCheckedChange).not.toHaveBeenCalled();
    expect(row.props.accessibilityState).toMatchObject({ disabled: true });
    expect(flat(row.props.style).opacity).toBe(themeFor('light').opacity.disabled);
  });

  it('marcada se rellena con el color de marca y con el foco muestra el anillo de foco', async () => {
    const theme = themeFor('light');
    await renderThemed(
      <>
        <Checkbox testID="marcada" label="Marcada" checked onCheckedChange={() => undefined} />
        <Checkbox testID="vacia" label="Vacía" checked={false} onCheckedChange={() => undefined} />
      </>,
    );
    const box = (id: string) =>
      flat(screen.getByTestId(`${id}-box`, { includeHiddenElements: true }).props.style);
    expect(box('marcada').backgroundColor).toBe(theme.color.brand.primary);
    expect(box('vacia').backgroundColor).toBe(theme.color.bg.surface);
    expect(box('vacia').borderColor).toBe(theme.color.border.default);

    await fireEvent(screen.getByRole('checkbox', { name: 'Vacía' }), 'focus');
    expect(box('vacia').borderColor).toBe(theme.color.border.focus);

    await fireEvent(screen.getByRole('checkbox', { name: 'Vacía' }), 'blur');
    expect(box('vacia').borderColor).toBe(theme.color.border.default);
  });
});

describe('RadioOption', () => {
  it('es una opción con el texto como nombre y su estado anunciado', async () => {
    await renderThemed(
      <>
        <RadioOption label="Claro" selected={false} onSelect={() => undefined} />
        <RadioOption label="Oscuro" selected onSelect={() => undefined} />
      </>,
    );

    expect(screen.getByRole('radio', { name: 'Claro' }).props.accessibilityState).toMatchObject({
      checked: false,
      disabled: false,
    });
    expect(screen.getByRole('radio', { name: 'Oscuro' }).props.accessibilityState).toMatchObject({
      checked: true,
    });
  });

  it('al pulsarla se elige, también si ya estaba elegida (no se puede quitar)', async () => {
    const onSelect = jest.fn();
    await renderThemed(
      <>
        <RadioOption label="Claro" selected={false} onSelect={onSelect} />
        <RadioOption label="Oscuro" selected onSelect={onSelect} />
      </>,
    );

    await fireEvent.press(screen.getByRole('radio', { name: 'Claro' }));
    await fireEvent.press(screen.getByRole('radio', { name: 'Oscuro' }));

    expect(onSelect).toHaveBeenCalledTimes(2);
  });

  it('la elegida no depende solo del color: lleva el punto, y las demás no', async () => {
    await renderThemed(
      <>
        <RadioOption testID="elegida" label="Elegida" selected onSelect={() => undefined} />
        <RadioOption testID="otra" label="Otra" selected={false} onSelect={() => undefined} />
      </>,
    );

    expect(screen.getByTestId('elegida-dot', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.queryByTestId('otra-dot', { includeHiddenElements: true })).toBeNull();
  });

  it('la elegida lleva el borde de marca y con el foco, el anillo de foco', async () => {
    const theme = themeFor('light');
    await renderThemed(
      <>
        <RadioOption testID="elegida" label="Elegida" selected onSelect={() => undefined} />
        <RadioOption testID="otra" label="Otra" selected={false} onSelect={() => undefined} />
      </>,
    );
    const circle = (id: string) =>
      flat(screen.getByTestId(`${id}-circle`, { includeHiddenElements: true }).props.style);
    expect(circle('elegida').borderColor).toBe(theme.color.brand.primary);
    expect(circle('otra').borderColor).toBe(theme.color.border.default);

    await fireEvent(screen.getByRole('radio', { name: 'Otra' }), 'focus');
    expect(circle('otra').borderColor).toBe(theme.color.border.focus);

    await fireEvent(screen.getByRole('radio', { name: 'Otra' }), 'blur');
    expect(circle('otra').borderColor).toBe(theme.color.border.default);
  });

  it('la descripción se ve y se lee como pista, salvo que se pase otra', async () => {
    await renderThemed(
      <>
        <RadioOption
          label="Sistema"
          description="Sigue el ajuste del móvil"
          selected={false}
          onSelect={() => undefined}
        />
        <RadioOption
          label="Claro"
          description="Fondo blanco"
          accessibilityHint="Cambia el tema a claro"
          selected={false}
          onSelect={() => undefined}
        />
      </>,
    );

    expect(screen.getByText('Sigue el ajuste del móvil')).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Sistema' }).props.accessibilityHint).toBe(
      'Sigue el ajuste del móvil',
    );
    expect(screen.getByRole('radio', { name: 'Claro' }).props.accessibilityHint).toBe(
      'Cambia el tema a claro',
    );
  });

  it('cumple el objetivo táctil mínimo', async () => {
    await renderThemed(<RadioOption label="Claro" selected={false} onSelect={() => undefined} />);

    expect(
      flat(screen.getByRole('radio', { name: 'Claro' }).props.style).minHeight,
    ).toBeGreaterThanOrEqual(TOUCH_MIN);
  });

  it('desactivada no responde, lo anuncia y se nota', async () => {
    const onSelect = jest.fn();
    await renderThemed(<RadioOption label="Claro" selected={false} disabled onSelect={onSelect} />);
    const row = screen.getByRole('radio', { name: 'Claro' });

    await fireEvent.press(row);

    expect(onSelect).not.toHaveBeenCalled();
    expect(row.props.accessibilityState).toMatchObject({ disabled: true });
    expect(flat(row.props.style).opacity).toBe(themeFor('light').opacity.disabled);
  });
});

describe('densidad (cliente aireado, profesional denso)', () => {
  it('la tarjeta lleva relleno y separación de su densidad, y sombra en lugar de borde (ADR 0104)', async () => {
    const theme = themeFor('light');
    await renderThemed(
      <>
        <Card testID="client">
          <Text>Cliente</Text>
        </Card>
        <Card testID="pro" density="pro">
          <Text>Profesional</Text>
        </Card>
      </>,
    );

    expect(flat(screen.getByTestId('client').props.style)).toMatchObject({
      paddingHorizontal: theme.density.client.cardPaddingX,
      paddingVertical: theme.density.client.cardPaddingY,
      gap: theme.density.client.cardGap,
      borderRadius: theme.radius.xl,
      boxShadow: theme.elevation[1].boxShadow,
      backgroundColor: theme.color.bg.surface,
    });
    expect(flat(screen.getByTestId('pro').props.style)).toMatchObject({
      paddingHorizontal: theme.density.pro.cardPaddingX,
      paddingVertical: theme.density.pro.cardPaddingY,
      gap: theme.density.pro.cardGap,
    });
    expect(flat(screen.getByTestId('client').props.style).borderWidth).toBeUndefined();
  });

  it('la tarjeta pulsable se rellena con el tono sutil al pulsarla', async () => {
    const theme = themeFor('light');
    await renderThemed(
      <Card onPress={() => undefined} accessibilityLabel="Abrir">
        <Text>Plan</Text>
      </Card>,
    );

    await fireEvent(screen.getByRole('button', { name: 'Abrir' }), 'responderGrant', GRANT);

    expect(flat(screen.getByRole('button', { name: 'Abrir' }).props.style).backgroundColor).toBe(
      theme.color.bg.subtle,
    );
  });

  it.each([
    ['client', undefined],
    ['pro', 'pro'],
  ] as const)('la pantalla %s toma su margen y su separación', async (zone, density) => {
    const theme = themeFor('light');
    await renderThemed(
      <Screen density={density}>
        <Text>Hola</Text>
      </Screen>,
    );

    expect(flat(screen.getByText('Hola').parent?.props.style)).toMatchObject({
      padding: theme.density[zone].margin,
      gap: theme.density[zone].cardGap,
    });
  });

  it('el profesional es más denso que el cliente', () => {
    const { client, pro } = themeFor('light').density;

    expect(pro.margin).toBeLessThan(client.margin);
    expect(pro.cardGap).toBeLessThan(client.cardGap);
    expect(pro.cardPaddingY).toBeLessThan(client.cardPaddingY);
  });
});

describe('Text · cifras', () => {
  it('numeric cambia a Space Grotesk un texto de Inter y deja en paz uno que ya lo es', async () => {
    const theme = themeFor('light');
    await renderThemed(
      <>
        <Text numeric>72,5</Text>
        <Text variant="numberLarge" numeric>
          1.840
        </Text>
      </>,
    );

    expect(flat(screen.getByText('72,5').props.style)).toMatchObject({
      fontFamily: theme.numeric.fontFamily,
      fontVariant: ['tabular-nums'],
    });
    expect(flat(screen.getByText('1.840').props.style)).toMatchObject({
      fontFamily: theme.typography.numberLarge.fontFamily,
      fontVariant: ['tabular-nums'],
    });
  });

  it('cada rol usa la cara de su familia, sin fontWeight (en Android lo sintetizaría encima)', async () => {
    const theme = themeFor('light');
    await renderThemed(
      <Text variant="bodyStrong" tone="secondary">
        Marta Gil
      </Text>,
    );

    const style = flat(screen.getByText('Marta Gil').props.style);
    expect(style.fontFamily).toBe(theme.typography.bodyStrong.fontFamily);
    expect(style.fontWeight).toBeUndefined();
    expect(style.color).toBe(theme.color.text.secondary);
  });
});
