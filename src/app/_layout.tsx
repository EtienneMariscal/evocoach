import { QueryClientProvider } from '@tanstack/react-query';
import { StatusBar } from 'expo-status-bar';
import { setBackgroundColorAsync } from 'expo-system-ui';
import { useEffect } from 'react';

import '@/core/i18n';
import { logger } from '@/core/logging';
import { startMonitoring } from '@/core/logging/monitoring';
import { queryClient } from '@/core/query';
import { startOnlineManager } from '@/core/query/network';
import { SessionGate, holdSplash } from '@/features/auth';
import { ToastHost } from '@/features/feedback';
import { AppNavigator } from '@/features/navigation';
import { saveThemePreference, useStoredThemePreference } from '@/features/settings';
import { PersistedQueryCache } from '@/features/sync';
import { ThemeProvider, useAppFonts, useTheme } from '@/ui/theme';

// Si falla la propia raíz (los proveedores) se enseña la pantalla de error, con su propio tema (ADR 0018).
export { RootErrorBoundary as ErrorBoundary } from '@/features/feedback';

// Antes del primer render: el registro de fallos (consola en desarrollo; Sentry UE si el build trae DSN, T2.10).
startMonitoring();

// Las consultas se pausan sin red y siguen solas al volver: TanStack Query lee la red del dispositivo (T2.11, ADR 0023).
startOnlineManager();

// La pantalla de carga nativa sigue puesta hasta que `SessionGate` sepa si hay sesión.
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
  // Las fuentes del diseño (Inter y Space Grotesk) se cargan junto con la sesión: la pantalla de carga nativa no se quita hasta
  // tener las dos cosas. Si fallan, la app arranca con la fuente del sistema y el fallo se registra.
  const { ready: fontsReady, error: fontsError } = useAppFonts();
  // El tema elegido en Ajustes se guarda en el dispositivo (T2.12, ADR 0024). `ThemeProvider` solo lee su preferencia inicial
  // al montarse, así que se espera a tenerla (milisegundos, con la pantalla de carga nativa todavía puesta).
  const storedTheme = useStoredThemePreference();

  useEffect(() => {
    if (fontsError !== null) {
      logger.warn('boot.fonts_failed', fontsError);
    }
  }, [fontsError]);

  if (!storedTheme.loaded) {
    return null;
  }

  return (
    <ThemeProvider
      initialPreference={storedTheme.preference}
      onPreferenceChange={saveThemePreference}
    >
      <QueryClientProvider client={queryClient}>
        <SessionGate assetsReady={fontsReady}>
          <SystemChrome />
          {/* Las zonas y sus guardas (acceso, alta, profesional, cliente) están en `AppNavigator`. La caché de consultas del disco
              (T6.7) se restaura antes de pintarlas, para que un arranque sin red enseñe lo último que se vio. */}
          <PersistedQueryCache>
            <AppNavigator />
          </PersistedQueryCache>
          <ToastHost />
        </SessionGate>
      </QueryClientProvider>
    </ThemeProvider>
  );
}
