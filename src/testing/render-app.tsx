import type { QueryClient } from '@tanstack/react-query';
import { renderRouter } from 'expo-router/testing-library';

import { createTestQueryClient, QueryTestProvider } from '@/core/query/test-utils';
import { ToastHost } from '@/features/feedback';
import { AppNavigator } from '@/features/navigation';
import { saveThemePreference } from '@/features/settings';
import { PersistedQueryCache } from '@/features/sync';
import { ThemeProvider } from '@/ui/theme';

/**
 * Pinta la app REAL (las rutas de `src/app`, sus pantallas y `AppNavigator`) en una URL, con un cliente de consultas de
 * prueba. Solo se sustituye el `_layout` raíz por uno sin `SessionGate` (que arrancaría Supabase): la sesión se fija con
 * `useSessionStore` y el perfil con un `onboardingRepository` simulado, como en el resto de pruebas. El tema se guarda como
 * en la app real (`saveThemePreference`), pero siempre arranca en `system`: no lee el almacén. Quien lo use debe llamar antes
 * a `mockNativeSettings()` (el tema toca módulos nativos) y simular `@/core/storage/device-preferences` si pulsa el tema.
 *
 * `persistedCache` monta también la puerta de la caché de consultas del disco (`PersistedQueryCache`, T6.7) como lo hace el
 * `_layout` real, para probar un arranque que restaura lo guardado: quien lo use simula `openQueryCacheStore` de
 * `@/core/offline/runtime` (ver `today-offline.test.tsx`). Sin ella, la caché empieza vacía.
 */
export async function renderApp(initialUrl: string, options: { persistedCache?: boolean } = {}) {
  const queryClient: QueryClient = createTestQueryClient();
  const navigator = <AppNavigator />;
  const Root = () => (
    <ThemeProvider onPreferenceChange={saveThemePreference}>
      <QueryTestProvider client={queryClient}>
        {options.persistedCache === true ? (
          <PersistedQueryCache>{navigator}</PersistedQueryCache>
        ) : (
          navigator
        )}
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
