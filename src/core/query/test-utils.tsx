import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

/** Un cliente para las pruebas: sin reintentos ni temporizadores de limpieza, y uno nuevo por prueba. */
export function createTestQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: Infinity },
      // Sin `gcTime` una mutación deja un temporizador de 5 minutos que mantiene vivo el proceso de Jest al terminar.
      mutations: { retry: false, gcTime: Infinity },
    },
  });
}

/** Envuelve en el proveedor de consultas con el cliente dado. */
export function QueryTestProvider({
  client,
  children,
}: {
  client: QueryClient;
  children: ReactNode;
}) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
