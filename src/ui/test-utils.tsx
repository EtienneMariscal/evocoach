import { render } from '@testing-library/react-native';
import type { ReactElement } from 'react';
import { AccessibilityInfo, Appearance, StyleSheet, type StyleProp } from 'react-native';

import { ThemeProvider, darkTheme, lightTheme, type Theme, type ThemePreference } from './theme';

/** Evita que las pruebas toquen el módulo nativo de apariencia y el de accesibilidad. */
export function mockNativeSettings() {
  jest.spyOn(Appearance, 'setColorScheme').mockImplementation(() => undefined);
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
  jest.spyOn(AccessibilityInfo, 'addEventListener').mockReturnValue({ remove: jest.fn() });
}

/** Pinta dentro del proveedor del tema, forzando el claro o el oscuro. */
export function renderThemed(ui: ReactElement, preference: ThemePreference = 'light') {
  return render(<ThemeProvider initialPreference={preference}>{ui}</ThemeProvider>);
}

export const themeFor = (preference: 'light' | 'dark'): Theme =>
  preference === 'dark' ? darkTheme : lightTheme;

/** El estilo final de un elemento, con arrays y funciones resueltos. */
export function flat(style: StyleProp<object>): Record<string, unknown> {
  return (StyleSheet.flatten(style) ?? {}) as Record<string, unknown>;
}
