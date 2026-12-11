import { QueryCache, QueryClient } from '@tanstack/react-query';

import { retryDelay, shouldRetry } from '@/core/errors';

import { logQueryError } from './log-query-error';
import { QUERY_CACHE_MAX_AGE_MS } from './query-cache-persistence';

/**
 * El cliente de TanStack Query de la app (estado del servidor). Qué decide (ADR 0023):
 *   - Reintentos: solo lo pasajero (red, servidor), con espera exponencial y un tope; un error de permisos, de datos o de
 *     negocio no se repite (ADR 0018).
 *   - Consultas `offlineFirst`: el primer intento se hace SIEMPRE, aunque el sistema diga que no hay red (puede equivocarse);
 *     si falla por la red, el reintento espera a que vuelva (`startOnlineManager`) y sigue solo. Mientras espera, la consulta
 *     sin datos está `paused` (`isWaitingForNetwork`): la pantalla lo trata como un error de red, no como «cargando».
 *   - Escrituras `always`: una acción del profesional sin red falla enseguida con `network` (con «Reintentar») en vez de quedar
 *     colgada. No se reintentan; las que no pueden perderse van por la outbox, no por aquí.
 *   - Un fallo definitivo de una consulta se registra una vez (`logQueryError`); avisar a la persona lo decide cada pantalla.
 *   - Sin refresco al volver a primer plano (`refetchOnWindowFocus: false`): la ventana no existe en móvil. Se activará, con el
 *     `focusManager` de `AppState`, en la primera pantalla que lo necesite.
 *   - Las consultas viven en memoria `QUERY_CACHE_MAX_AGE_MS` (`gcTime`) aunque nadie las mire (T6.7): lo que se restaura del disco
 *     no tiene quien lo observe y, con los 5 minutos de TanStack Query, se borraría de la memoria (y del siguiente volcado) antes de
 *     que la persona vuelva a esa pantalla.
 * Cada consulta decide cuánto tarda en caducar (`staleTime`).
 */
export function createQueryClient(): QueryClient {
  return new QueryClient({
    queryCache: new QueryCache({
      onError: (error) => {
        logQueryError(error);
      },
    }),
    defaultOptions: {
      queries: {
        retry: shouldRetry,
        retryDelay,
        refetchOnWindowFocus: false,
        networkMode: 'offlineFirst',
        gcTime: QUERY_CACHE_MAX_AGE_MS,
      },
      mutations: { networkMode: 'always' },
    },
  });
}

/** El cliente único de la app: `_layout.tsx` lo pone en el proveedor. */
export const queryClient = createQueryClient();
