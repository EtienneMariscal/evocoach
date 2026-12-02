import type { QueryClient } from '@tanstack/react-query';
import { renderRouter } from 'expo-router/testing-library';

import { createTestQueryClient, QueryTestProvider } from '@/core/query/test-utils';
import { ToastHost } from '@/features/feedback';
import { AppNavigator } from '@/features/navigation';
import { ThemeProvider } from '@/ui/theme';

/**
 * Pinta la app REAL (las rutas de `src/app`, sus pantallas y `AppNavigator`) en una URL, con un cliente de consultas de
 * prueba. Solo se sustituye el `_layout` raíz por uno sin `SessionGate` (que arrancaría Supabase): la sesión se fija con
 * `useSessionStore` y el perfil con un `onboardingRepository` simulado, como en el resto de pruebas. Quien lo use debe
 * llamar antes a `mockNativeSettings()` (el tema toca módulos nativos).
 */
export async function renderApp(initialUrl: string) {
  const queryClient: QueryClient = createTestQueryClient();
  const Root = () => (
    <ThemeProvider>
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
