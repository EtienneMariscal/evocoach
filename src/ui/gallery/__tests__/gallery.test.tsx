import { fireEvent, screen } from '@testing-library/react-native';

import { darkTheme, lightTheme } from '../../theme';
import { flat, mockNativeSettings, renderThemed } from '../../test-utils';
import { Gallery } from '..';

const SECTIONS = [
  'Tema',
  'Tipografía',
  'Colores de texto',
  'Botones',
  'Campos',
  'Tarjetas',
  'Filas de lista',
  'Colores semánticos',
  'Espaciado',
];
const TOUCH_MIN = 48;

beforeEach(() => {
  mockNativeSettings();
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('galería de componentes', () => {
  it('muestra todas las primitivas: una sección por cada una', async () => {
    await renderThemed(<Gallery />);

    expect(screen.getByRole('header', { name: 'Galería de componentes' })).toBeTruthy();
    for (const title of SECTIONS) {
      expect(screen.getByRole('header', { name: title })).toBeTruthy();
    }
  });

  describe.each([
    ['claro', 'light'],
    ['oscuro', 'dark'],
  ] as const)('auditoría de accesibilidad en el tema %s', (_label, scheme) => {
    it('todo botón tiene nombre accesible y un objetivo táctil de al menos 48 dp', async () => {
      await renderThemed(<Gallery />, scheme);

      const buttons = screen.getAllByRole('button');
      const named = screen.getAllByRole('button', { name: /.+/ });
      expect(buttons.length).toBeGreaterThanOrEqual(13);
      expect(named).toHaveLength(buttons.length);
      for (const button of buttons) {
        const style = flat(button.props.style);
        expect(style.minHeight).toBeGreaterThanOrEqual(TOUCH_MIN);
      }
    });

    it('todo campo de texto tiene nombre accesible y un objetivo táctil de al menos 48 dp', async () => {
      await renderThemed(<Gallery />, scheme);

      const labels = ['Correo', 'Contraseña', 'Peso (kg)', 'Campo desactivado', 'Notas'];
      for (const label of labels) {
        const field = screen.getByLabelText(label);
        expect(field.props.accessibilityLabel).toBe(label);
        expect(flat(field.props.style).minHeight).toBeGreaterThanOrEqual(TOUCH_MIN);
      }
    });

    it('el error de un campo se anuncia como alerta', async () => {
      await renderThemed(<Gallery />, scheme);

      expect(screen.getAllByRole('alert')).toHaveLength(1);
    });

    it('los botones desactivados y cargando se anuncian como tales', async () => {
      await renderThemed(<Gallery />, scheme);

      expect(
        screen.getByRole('button', { name: 'Desactivado' }).props.accessibilityState,
      ).toMatchObject({
        disabled: true,
      });
      expect(
        screen.getByRole('button', { name: 'Guardando' }).props.accessibilityState,
      ).toMatchObject({
        busy: true,
      });
    });

    it('lleva el fondo de pantalla del tema', async () => {
      await renderThemed(<Gallery />, scheme);

      const theme = scheme === 'dark' ? darkTheme : lightTheme;
      expect(flat(screen.getByTestId('gallery').props.style).backgroundColor).toBe(
        theme.color.bg.canvas,
      );
    });
  });

  it('se puede cambiar de tema desde la propia galería', async () => {
    await renderThemed(<Gallery />, 'light');
    expect(flat(screen.getByTestId('gallery').props.style).backgroundColor).toBe(
      lightTheme.color.bg.canvas,
    );

    await fireEvent.press(screen.getByRole('button', { name: 'dark' }));

    expect(flat(screen.getByTestId('gallery').props.style).backgroundColor).toBe(
      darkTheme.color.bg.canvas,
    );
  });

  it('los botones suman pulsaciones', async () => {
    await renderThemed(<Gallery />);
    expect(screen.getByText('Pulsaciones: 0')).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Primario' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Tarjeta pulsable' }));

    expect(screen.getByText('Pulsaciones: 2')).toBeTruthy();
  });
});
