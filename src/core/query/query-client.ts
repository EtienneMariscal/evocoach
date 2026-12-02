import { QueryClient } from '@tanstack/react-query';

/**
 * El cliente de TanStack Query de la app (estado del servidor). Aquí solo van los valores por defecto mínimos: T2.11 añade las
 * fábricas de claves, `onlineManager` con NetInfo y la persistencia. Cada consulta decide cuándo reintenta (los errores de
 * negocio no se reintentan) y cuánto tarda en caducar.
 */
export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: 1, refetchOnWindowFocus: false },
    },
  });
}

/** El cliente único de la app: `_layout.tsx` lo pone en el proveedor. */
export const queryClient = createQueryClient();
