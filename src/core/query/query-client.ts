import { QueryClient } from '@tanstack/react-query';

import { retryDelay, shouldRetry } from '@/core/errors';

/**
 * El cliente de TanStack Query de la app (estado del servidor). Aquí solo van los valores por defecto mínimos: T2.11 añade las
 * fábricas de claves, `onlineManager` con NetInfo y la persistencia. Los reintentos siguen la política de errores (ADR 0018):
 * solo lo pasajero (red, servidor), con espera exponencial y un tope; un error de permisos, de datos o de negocio no se repite.
 * Las mutaciones no se reintentan (las que importan van por la outbox). Cada consulta decide cuánto tarda en caducar.
 */
export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: shouldRetry, retryDelay, refetchOnWindowFocus: false },
    },
  });
}

/** El cliente único de la app: `_layout.tsx` lo pone en el proveedor. */
export const queryClient = createQueryClient();
