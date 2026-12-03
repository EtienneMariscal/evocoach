import type { QueryClient } from '@tanstack/react-query';
import { renderRouter } from 'expo-router/testing-library';

import { createTestQueryClient, QueryTestProvider } from '@/core/query/test-utils';
import { ToastHost } from '@/features/feedback';
import { AppNavigator } from '@/features/navigation';
import { saveThemePreference } from '@/features/settings';
import { ThemeProvider } from '@/ui/theme';

/**
 * Pinta la app REAL (las rutas de `src/app`, sus pantallas y `AppNavigator`) en una URL, con un cliente de consultas de
 * prueba. Solo se sustituye el `_layout` raíz por uno sin `SessionGate` (que arrancaría Supabase): la sesión se fija con
 * `useSessionStore` y el perfil con un `onboardingRepository` simulado, como en el resto de pruebas. El tema se guarda como
 * en la app real (`saveThemePreference`), pero siempre arranca en `system`: no lee el almacén. Quien lo use debe llamar antes
 * a `mockNativeSettings()` (el tema toca módulos nativos) y simular `@/core/storage/device-preferences` si pulsa el tema.
 */
export async function renderApp(initialUrl: string) {
  const queryClient: QueryClient = createTestQueryClient();
  const Root = () => (
    <ThemeProvider onPreferenceChange={saveThemePreference}>
      <QueryTestProvider client={queryClient}>
        <AppNavigator />
        <ToastHost />
      </QueryTestProvider>
    </ThemeProvider>
  );

  const result = await renderRouter(
    { appDir: 'src/app', overrides: { _layout: Root } },
    { initialUrl },
  );
  return { ...result, queryClient };
}
