import type { ErrorBoundaryProps } from 'expo-router';
import { useEffect } from 'react';

import { logger } from '@/core/logging';
import { ThemeProvider } from '@/ui/theme';

import { ErrorScreen } from './ErrorScreen';

/**
 * El `ErrorBoundary` de una ZONA de rutas (Expo Router, ADR 0018): se exporta desde el `_layout.tsx` de cada zona
 * (`export { ErrorBoundary } from '@/features/feedback'`) y sustituye a esa zona entera si una de sus pantallas falla al
 * pintarse, en vez de dejar la app en blanco. Va DENTRO de los proveedores de la raíz (tema, consultas), así que no pone los suyos.
 * `retry` vuelve a montar la ruta. El fallo se registra una vez (`ui.error_boundary`): Sentry recibe la traza y, de un `AppError`,
 * su código y su `cause`; el mensaje de cualquier otro error no sale sin limpiar (ADR 0021).
 */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  useEffect(() => {
    logger.error('ui.error_boundary', error);
  }, [error]);

  return <ErrorScreen error={error} onRetry={() => void retry()} />;
}

/**
 * El `ErrorBoundary` de la RAÍZ: envuelve el `_layout` que monta los proveedores, así que cuando falla no hay tema. Pone el
 * suyo (solo tema: no depende de la sesión ni de las consultas, que pueden ser lo que falló).
 */
export function RootErrorBoundary(props: ErrorBoundaryProps) {
  return (
    <ThemeProvider>
      <ErrorBoundary {...props} />
    </ThemeProvider>
  );
}
