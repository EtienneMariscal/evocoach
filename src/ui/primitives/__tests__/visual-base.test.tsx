import { fireEvent, screen } from '@testing-library/react-native';

import { flat, mockNativeSettings, renderThemed, themeFor } from '../../test-utils';
import { ICON_PATHS } from '../icon-paths';
import { Button, Icon, ListItem, TabButton, Text } from '../index';

// La base visual del ADR 0104: iconos, botones en píldora, filas sueltas y botón de pestaña.
beforeEach(() => {
  mockNativeSettings();
});

type Json = { props: Record<string, unknown>; children: (Json | string)[] | null };
const nodes = (json: unknown): Json[] => {
  const node = json as Json;
  return [node, ...(node.children ?? []).flatMap((c) => (typeof c === 'string' ? [] : nodes(c)))];
};

describe('Icon', () => {
  it('pinta todos los trazos con el color del tono y el grosor del diseño', async () => {
    await renderThemed(<Icon name="calendar" tone="danger" testID="icon" />, 'dark');

    const paths = nodes(screen.toJSON()).filter((node) => typeof node.props.d === 'string');

    expect(paths.map((path) => path.props.d)).toEqual(ICON_PATHS.calendar);
    for (const path of paths) {
      expect(path.props.strokeWidth).toBe(themeFor('dark').size.iconStroke);
      expect(JSON.stringify(path.props.stroke)).toContain(
        String(Number.parseInt(`FF${themeFor('dark').color.feedback.danger.slice(1)}`, 16)),
      );
    }
  });

  it('es decorativo: el lector de pantalla no lo ve', async () => {
    await renderThemed(<Icon name="check" testID="icon" />);

    expect(screen.queryByTestId('icon')).toBeNull();
    expect(screen.getByTestId('icon', { includeHiddenElements: true })).toBeTruthy();
  });
});

describe('Button con icono', () => {
  it('es una píldora y el icono no cambia su nombre', async () => {
    await renderThemed(<Button testID="b" icon="play" label="Empezar" onPress={() => undefined} />);

    const button = screen.getByRole('button', { name: 'Empezar' });

    expect(flat(button.props.style).borderRadius).toBe(themeFor('light').radius.full);
    expect(nodes(screen.toJSON()).some((node) => node.props.d === ICON_PATHS.play[0])).toBe(true);
  });

  it('mientras carga enseña la carga en lugar del icono', async () => {
    await renderThemed(<Button icon="play" label="Empezar" loading onPress={() => undefined} />);

    expect(screen.getByTestId('button-spinner')).toBeOnTheScreen();
    expect(nodes(screen.toJSON()).some((node) => node.props.d === ICON_PATHS.play[0])).toBe(false);
  });
});

describe('ListItem suelto (`card`)', () => {
  const card = () => ({
    borderRadius: themeFor('light').radius.xl,
    boxShadow: themeFor('light').elevation[1].boxShadow,
  });

  it.each([
    ['informativa', <ListItem key="i" card testID="row" title="Fila" />],
    ['pulsable', <ListItem key="p" card testID="row" title="Fila" onPress={() => undefined} />],
    [
      'con un control aparte',
      <ListItem
        key="a"
        card
        testID="row"
        title="Fila"
        onPress={() => undefined}
        action={<Text>x</Text>}
      />,
    ],
  ])('una fila %s es una tarjeta', async (_name, row) => {
    await renderThemed(row);

    expect(flat(screen.getByTestId('row').props.style)).toMatchObject(card());
  });

  it('sin `card` no lleva ni esquinas ni sombra (va dentro de un recuadro)', async () => {
    await renderThemed(<ListItem testID="row" title="Fila" />);

    const style = flat(screen.getByTestId('row').props.style);
    expect(style.borderRadius).toBeUndefined();
    expect(style.boxShadow).toBeUndefined();
  });
});

describe('TabButton', () => {
  it('dice su nombre y si es la activa, y mide al menos 48 dp', async () => {
    const onPress = jest.fn();
    await renderThemed(
      <TabButton label="Plan" focused onPress={onPress}>
        {null}
      </TabButton>,
    );

    const button = screen.getByRole('button', { name: 'Plan', selected: true });
    await fireEvent.press(button);

    expect(onPress).toHaveBeenCalledTimes(1);
    expect(flat(button.props.style)).toMatchObject({
      minHeight: 48,
      minWidth: 48,
      backgroundColor: themeFor('light').color.brand.tint,
    });
  });
});

describe('profundidad', () => {
  it('en claro es una sombra y en oscuro un filo por dentro; lo que flota lleva más', () => {
    const [light, dark] = [themeFor('light').elevation, themeFor('dark').elevation];

    expect(light[0]).toEqual({});
    expect(light[1].boxShadow).not.toContain('inset');
    expect(dark[1].boxShadow).toMatch(/^inset/);
    for (const levels of [light, dark]) {
      expect(levels[2].boxShadow).not.toBe(levels[1].boxShadow);
      expect(levels[3]).toEqual(levels[2]);
    }
  });
});
