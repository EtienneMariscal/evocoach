import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { AccessibilityInfo, Appearance, useColorScheme, useWindowDimensions } from 'react-native';

import { themes, type ColorScheme, type Theme } from './themes';

/** `system` sigue el ajuste del sistema operativo; `light` y `dark` lo fuerzan. */
export type ThemePreference = 'system' | 'light' | 'dark';

type ThemeContextValue = {
  /** El tema en uso: el que reciben los estilos. */
  theme: Theme;
  /** El esquema resuelto (`system` ya traducido a claro u oscuro). */
  scheme: ColorScheme;
  preference: ThemePreference;
  setPreference: (preference: ThemePreference) => void;
  /** El usuario pidió «reducir movimiento» en los ajustes del sistema: hay que anular las animaciones. */
  reduceMotion: boolean;
  /** El tamaño de letra elegido en los ajustes del sistema (1 es el normal). */
  fontScale: number;
};

const ThemeContext = createContext<ThemeContextValue | null>(null);

export type ThemeProviderProps = {
  children: ReactNode;
  /** Preferencia con la que arranca. La persistencia la pone quien monta el proveedor (T2.12), no el sistema de diseño. */
  initialPreference?: ThemePreference;
  /** Se llama al cambiar la preferencia, para guardarla. */
  onPreferenceChange?: (preference: ThemePreference) => void;
};

function useReduceMotionSetting(): boolean {
  const [reduceMotion, setReduceMotion] = useState(false);
  useEffect(() => {
    let active = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((enabled) => {
      if (active) {
        setReduceMotion(enabled);
      }
    });
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion);
    return () => {
      active = false;
      subscription.remove();
    };
  }, []);
  return reduceMotion;
}

/** Que los componentes nativos (diálogos, teclado, barras) sigan el esquema elegido y no el del sistema. */
function applyNativeScheme(preference: ThemePreference): void {
  Appearance.setColorScheme(preference === 'system' ? 'unspecified' : preference);
}

export function ThemeProvider({
  children,
  initialPreference = 'system',
  onPreferenceChange,
}: ThemeProviderProps) {
  const [preference, setPreferenceState] = useState<ThemePreference>(initialPreference);
  const systemScheme = useColorScheme();
  const reduceMotion = useReduceMotionSetting();
  // Se lee una vez aquí, y no en cada texto: son cientos en una lista.
  const { fontScale } = useWindowDimensions();

  useEffect(() => {
    applyNativeScheme(initialPreference);
    // Solo al montar: después lo hace `setPreference`, en el mismo evento que el cambio de estado.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const setPreference = useCallback(
    (next: ThemePreference) => {
      applyNativeScheme(next);
      setPreferenceState(next);
      onPreferenceChange?.(next);
    },
    [onPreferenceChange],
  );

  const scheme: ColorScheme =
    preference === 'system' ? (systemScheme === 'dark' ? 'dark' : 'light') : preference;

  const value = useMemo<ThemeContextValue>(
    () => ({ theme: themes[scheme], scheme, preference, setPreference, reduceMotion, fontScale }),
    [scheme, preference, setPreference, reduceMotion, fontScale],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

function useThemeContext(): ThemeContextValue {
  const value = useContext(ThemeContext);
  if (value === null) {
    throw new Error('useTheme y sus derivados solo funcionan dentro de <ThemeProvider>.');
  }
  return value;
}

/** El tema en uso. Re-renderiza al cambiar de claro a oscuro. */
export function useTheme(): Theme {
  return useThemeContext().theme;
}

/** La preferencia (`system`, `light`, `dark`), el esquema resuelto y cómo cambiarla (la pantalla de ajustes, T2.12). */
export function useThemePreference(): Pick<
  ThemeContextValue,
  'preference' | 'scheme' | 'setPreference'
> {
  const { preference, scheme, setPreference } = useThemeContext();
  return { preference, scheme, setPreference };
}

/** El tamaño de letra que la persona ha elegido en su móvil: 1 es el normal y 2 el máximo de Android. */
export function useFontScale(): number {
  return useThemeContext().fontScale;
}

/** `true` si hay que anular las animaciones (ajuste «reducir movimiento» del sistema). */
export function useReduceMotion(): boolean {
  return useThemeContext().reduceMotion;
}
