import { fireEvent, screen, within } from '@testing-library/react-native';

import { flat, mockNativeSettings, renderThemed, themeFor } from '../../test-utils';
import { Button, Screen, ScreenFooter, Segment, SegmentedControl, Text } from '../index';

beforeEach(() => {
  mockNativeSettings();
});

describe('SegmentedControl', () => {
  const onPress = jest.fn();
  const control = (
    <SegmentedControl testID="tabs" accessibilityLabel="Secciones">
      <Segment testID="one" label="Uno" selected onPress={() => onPress('one')} />
      <Segment testID="two" label="Dos" selected={false} onPress={() => onPress('two')} />
    </SegmentedControl>
  );

  it('es una lista de pestañas con nombre, y dice cuál está elegida', async () => {
    await renderThemed(control);

    expect(screen.getByTestId('tabs').props).toMatchObject({
      accessibilityRole: 'tablist',
      accessibilityLabel: 'Secciones',
    });
    expect(screen.getByRole('tab', { name: 'Uno' })).toBeSelected();
    expect(screen.getByRole('tab', { name: 'Dos' })).not.toBeSelected();
  });

  it('la elegida se ve por su borde, no solo por el tono, y todas miden lo que un dedo', async () => {
    await renderThemed(control);
    const theme = themeFor('light');

    expect(flat(screen.getByTestId('one').props.style)).toMatchObject({
      borderColor: theme.color.border.default,
      minHeight: theme.size.touchTarget.min,
    });
    expect(flat(screen.getByTestId('two').props.style)).toMatchObject({
      borderColor: 'transparent',
      minHeight: theme.size.touchTarget.min,
    });
  });

  it('con la letra grande las que no caben pasan a otra línea en vez de cortarse', async () => {
    await renderThemed(control);

    expect(flat(screen.getByTestId('tabs').props.style)).toMatchObject({ flexWrap: 'wrap' });
  });

  it('pulsar una avisa de cuál', async () => {
    await renderThemed(control);

    await fireEvent.press(screen.getByTestId('two'));

    expect(onPress.mock.calls).toEqual([['two']]);
  });
});

describe('Screen con footer', () => {
  it('lo deja fuera de lo que se desplaza, después del contenido', async () => {
    await renderThemed(
      <Screen
        testID="screen"
        footer={
          <ScreenFooter testID="footer">
            <Button label="Editar" onPress={() => undefined} oneLine />
          </ScreenFooter>
        }
      >
        <Text>Contenido</Text>
      </Screen>,
    );

    expect(
      within(screen.getByTestId('footer')).getByRole('button', { name: 'Editar' }),
    ).toBeOnTheScreen();
    const text = JSON.stringify(screen.toJSON());
    expect(text.indexOf('RCTScrollView')).toBeGreaterThanOrEqual(0);
    expect(text.indexOf('"footer"')).toBeGreaterThan(text.indexOf('Contenido'));
    // Ningún antepasado de la barra es la zona que se desplaza.
    let node = screen.getByTestId('footer').parent;
    while (node !== null) {
      expect(String(node.type)).not.toContain('ScrollView');
      node = node.parent;
    }
  });
});
