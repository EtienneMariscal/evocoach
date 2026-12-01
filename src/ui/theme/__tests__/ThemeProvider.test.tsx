import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { useState } from 'react';
import { AccessibilityInfo, Appearance, Pressable, Text, View } from 'react-native';

import {
  ThemeProvider,
  createStyles,
  darkColors,
  lightColors,
  useReduceMotion,
  useTheme,
  useThemePreference,
  type ThemePreference,
} from '..';

// `useColorScheme` de React Native lee el esquema con una referencia fija, así que un espía de `Appearance` no lo cambia: se
// sustituye el propio hook.
jest.mock('react-native/Libraries/Utilities/useColorScheme', () => ({
  __esModule: true,
  default: jest.fn(),
}));
const useColorSchemeMock = jest.requireMock<{ default: jest.Mock }>(
  'react-native/Libraries/Utilities/useColorScheme',
).default;

function mockSystemScheme(scheme: 'light' | 'dark') {
  useColorSchemeMock.mockReturnValue(scheme);
}

/** Enseña lo que devuelven los hooks y deja cambiar la preferencia con un botón por valor. */
function Probe() {
  const theme = useTheme();
  const { preference, scheme, setPreference } = useThemePreference();
  const reduceMotion = useReduceMotion();
  const options: ThemePreference[] = ['system', 'light', 'dark'];
  return (
    <View>
      <Text testID="scheme">{scheme}</Text>
      <Text testID="theme-scheme">{theme.scheme}</Text>
      <Text testID="canvas">{theme.color.bg.canvas}</Text>
      <Text testID="preference">{preference}</Text>
      <Text testID="reduce-motion">{String(reduceMotion)}</Text>
      {options.map((option) => (
        <Pressable
          key={option}
          testID={`set-${option}`}
          accessibilityRole="button"
          onPress={() => setPreference(option)}
        >
          <Text>{option}</Text>
        </Pressable>
      ))}
    </View>
  );
}

const text = (testID: string) => screen.getByTestId(testID).props.children as string;

beforeEach(() => {
  jest.spyOn(Appearance, 'setColorScheme').mockImplementation(() => undefined);
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
  jest.spyOn(AccessibilityInfo, 'addEventListener').mockReturnValue({ remove: jest.fn() });
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('ThemeProvider', () => {
  it('sin preferencia sigue el ajuste del sistema: claro', async () => {
    mockSystemScheme('light');

    await render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    );

    expect(text('preference')).toBe('system');
    expect(text('scheme')).toBe('light');
    expect(text('canvas')).toBe(lightColors.bg.canvas);
  });

  it('sin preferencia sigue el ajuste del sistema: oscuro', async () => {
    mockSystemScheme('dark');

    await render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    );

    expect(text('scheme')).toBe('dark');
    expect(text('canvas')).toBe(darkColors.bg.canvas);
  });

  it('una preferencia inicial forzada manda sobre el sistema', async () => {
    mockSystemScheme('light');

    await render(
      <ThemeProvider initialPreference="dark">
        <Probe />
      </ThemeProvider>,
    );

    expect(text('scheme')).toBe('dark');
    expect(text('theme-scheme')).toBe('dark');
    expect(Appearance.setColorScheme).toHaveBeenCalledWith('dark');
  });

  it('el tema se puede conmutar entre claro y oscuro, y volver al del sistema', async () => {
    mockSystemScheme('light');
    await render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    );
    expect(text('canvas')).toBe(lightColors.bg.canvas);

    await fireEvent.press(screen.getByTestId('set-dark'));
    expect(text('preference')).toBe('dark');
    expect(text('scheme')).toBe('dark');
    expect(text('canvas')).toBe(darkColors.bg.canvas);

    await fireEvent.press(screen.getByTestId('set-light'));
    expect(text('scheme')).toBe('light');
    expect(text('canvas')).toBe(lightColors.bg.canvas);

    await fireEvent.press(screen.getByTestId('set-system'));
    expect(text('preference')).toBe('system');
    expect(text('scheme')).toBe('light');
  });

  it('avisa a los componentes nativos: fuerza el esquema elegido y suelta el forzado con «system»', async () => {
    mockSystemScheme('light');
    await render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    );
    expect(Appearance.setColorScheme).toHaveBeenLastCalledWith('unspecified');

    await fireEvent.press(screen.getByTestId('set-dark'));
    expect(Appearance.setColorScheme).toHaveBeenLastCalledWith('dark');

    await fireEvent.press(screen.getByTestId('set-system'));
    expect(Appearance.setColorScheme).toHaveBeenLastCalledWith('unspecified');
  });

  it('avisa del cambio de preferencia para que quien monta el proveedor la guarde', async () => {
    mockSystemScheme('light');
    const onPreferenceChange = jest.fn();
    await render(
      <ThemeProvider onPreferenceChange={onPreferenceChange}>
        <Probe />
      </ThemeProvider>,
    );
    expect(onPreferenceChange).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByTestId('set-dark'));

    expect(onPreferenceChange).toHaveBeenCalledTimes(1);
    expect(onPreferenceChange).toHaveBeenCalledWith('dark');
  });

  it('useTheme fuera del proveedor falla con un mensaje claro', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);

    await expect(render(<Probe />)).rejects.toThrow('<ThemeProvider>');
  });
});

describe('reducir movimiento', () => {
  it('es falso por defecto y verdadero si el sistema lo pide', async () => {
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
    mockSystemScheme('light');

    await render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    );

    expect(await screen.findByText('true')).toBeTruthy();
    expect(text('reduce-motion')).toBe('true');
  });

  it('sigue los cambios del ajuste mientras la app está abierta', async () => {
    mockSystemScheme('light');
    let notify: (enabled: boolean) => void = () => undefined;
    jest.spyOn(AccessibilityInfo, 'addEventListener').mockImplementation((_event, handler) => {
      notify = handler as (enabled: boolean) => void;
      return { remove: jest.fn() };
    });

    await render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    );
    expect(text('reduce-motion')).toBe('false');

    await act(async () => {
      notify(true);
    });

    expect(text('reduce-motion')).toBe('true');
  });

  it('deja de escuchar al desmontarse', async () => {
    mockSystemScheme('light');
    const remove = jest.fn();
    jest.spyOn(AccessibilityInfo, 'addEventListener').mockReturnValue({ remove });

    const view = await render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    );
    await view.unmount();

    expect(remove).toHaveBeenCalledTimes(1);
  });
});

describe('createStyles', () => {
  const useStyles = createStyles((theme) => ({
    box: { backgroundColor: theme.color.bg.canvas, padding: theme.space[4] },
  }));

  const seen: object[] = [];
  // Un componente que se vuelve a pintar por su cuenta (sin que cambie el tema)
  function Box() {
    const [, setCount] = useState(0);
    const styles = useStyles();
    seen.push(styles);
    return (
      <Pressable testID="box" style={styles.box} onPress={() => setCount((count) => count + 1)} />
    );
  }

  beforeEach(() => {
    seen.length = 0;
  });

  it('da a cada tema sus colores y su espaciado', async () => {
    mockSystemScheme('light');
    await render(
      <ThemeProvider>
        <Probe />
        <Box />
      </ThemeProvider>,
    );
    expect(screen.getByTestId('box').props.style).toMatchObject({
      backgroundColor: lightColors.bg.canvas,
      padding: 16,
    });

    await fireEvent.press(screen.getByTestId('set-dark'));

    expect(screen.getByTestId('box').props.style).toMatchObject({
      backgroundColor: darkColors.bg.canvas,
      padding: 16,
    });
  });

  it('reutiliza la hoja de estilos mientras el tema no cambia', async () => {
    mockSystemScheme('light');
    await render(
      <ThemeProvider>
        <Probe />
        <Box />
      </ThemeProvider>,
    );
    // Dos renders más del mismo componente sin cambiar de tema
    await fireEvent.press(screen.getByTestId('box'));
    await fireEvent.press(screen.getByTestId('box'));

    expect(seen.length).toBeGreaterThanOrEqual(3);
    expect(new Set(seen).size).toBe(1);
  });
});
