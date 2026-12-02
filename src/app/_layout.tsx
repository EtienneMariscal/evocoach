import { QueryClientProvider } from '@tanstack/react-query';
import { StatusBar } from 'expo-status-bar';
import { setBackgroundColorAsync } from 'expo-system-ui';
import { useEffect } from 'react';

import '@/core/i18n';
import { queryClient } from '@/core/query';
import { SessionGate, holdSplash } from '@/features/auth';
import { AppNavigator } from '@/features/navigation';
import { ThemeProvider, useTheme } from '@/ui/theme';

// Antes del primer render: la pantalla de carga nativa sigue puesta hasta que `SessionGate` sepa si hay sesión.
holdSplash();

/**
 * Lo que depende del tema y vive fuera de las pantallas: el fondo de la ventana (sin él se ve un destello blanco al
 * cambiar de pantalla con el tema oscuro) y la barra de estado.
 */
function SystemChrome() {
  const theme = useTheme();

  useEffect(() => {
    void setBackgroundColorAsync(theme.color.bg.canvas);
  }, [theme.color.bg.canvas]);

  return <StatusBar style={theme.scheme === 'dark' ? 'light' : 'dark'} />;
}

export default function RootLayout() {
  return (
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        <SessionGate>
          <SystemChrome />
          {/* Las zonas y sus guardas (acceso, alta, profesional, cliente) están en `AppNavigator`. */}
          <AppNavigator />
        </SessionGate>
      </QueryClientProvider>
    </ThemeProvider>
  );
}
