import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { setBackgroundColorAsync } from 'expo-system-ui';
import { useEffect } from 'react';

import '@/core/i18n';
import { ThemeProvider, useTheme } from '@/ui/theme';

/**
 * Lo que depende del tema y vive fuera de las pantallas: el fondo de la ventana (sin él se ve un destello blanco al
 * cambiar de pantalla con el tema oscuro), la barra de estado y los colores de la cabecera de navegación.
 */
function ThemedStack() {
  const theme = useTheme();

  useEffect(() => {
    void setBackgroundColorAsync(theme.color.bg.canvas);
  }, [theme.color.bg.canvas]);

  return (
    <>
      <StatusBar style={theme.scheme === 'dark' ? 'light' : 'dark'} />
      <Stack
        screenOptions={{
          contentStyle: { backgroundColor: theme.color.bg.canvas },
          headerStyle: { backgroundColor: theme.color.bg.surface },
          headerTintColor: theme.color.text.primary,
          headerTitleStyle: { color: theme.color.text.primary },
        }}
      />
    </>
  );
}

export default function RootLayout() {
  return (
    <ThemeProvider>
      <ThemedStack />
    </ThemeProvider>
  );
}
