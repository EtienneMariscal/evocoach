import type { ErrorBoundaryProps } from 'expo-router';

import { ThemeProvider } from '@/ui/theme';

import { ErrorScreen } from './ErrorScreen';

/**
 * El `ErrorBoundary` de una ZONA de rutas (Expo Router, ADR 0018): se exporta desde el `_layout.tsx` de cada zona
 * (`export { ErrorBoundary } from '@/features/feedback'`) y sustituye a esa zona entera si una de sus pantallas falla al
 * pintarse, en vez de dejar la app en blanco. Va DENTRO de los proveedores de la raíz (tema, consultas), así que no pone los suyos.
 * `retry` vuelve a montar la ruta. Registrar el fallo en el logger (T2.10) es un efecto de este componente.
 */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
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
