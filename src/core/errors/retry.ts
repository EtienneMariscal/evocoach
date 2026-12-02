import { mapSupabaseError } from './map-supabase-error';

/** Reintentos de una consulta tras el primer fallo (3 intentos en total). */
export const MAX_QUERY_RETRIES = 2;
const RETRY_BASE_DELAY_MS = 1000;
const RETRY_MAX_DELAY_MS = 30_000;

/** `true` si repetir la misma operación puede salir bien: sin red o con un fallo del servidor. Nunca un 4xx ni la RLS. */
export function isRetryableError(error: unknown): boolean {
  return mapSupabaseError(error).retryable;
}

/**
 * La política de reintentos de las consultas de TanStack Query (`retry`): solo lo pasajero (red, 5xx) y con un tope. Un
 * error de negocio, de permisos o de datos no mejora por esperar. Las escrituras críticas no se reintentan aquí: pasan por la
 * outbox (T6.3).
 */
export function shouldRetry(failureCount: number, error: unknown): boolean {
  return failureCount < MAX_QUERY_RETRIES && isRetryableError(error);
}

/**
 * Crea el `retryDelay` de TanStack Query: espera exponencial (1 s, 2 s, 4 s… con tope de 30 s) con «jitter» (entre la mitad
 * y el total), para que muchos móviles que recuperan la red a la vez no vuelvan a la vez. `random` se inyecta en las pruebas.
 * Es una fábrica y no una función con un segundo parámetro porque TanStack llama a `retryDelay(intento, error)`.
 */
export function createRetryDelay(
  random: () => number = Math.random,
): (failureCount: number) => number {
  return (failureCount) => {
    const ceiling = Math.min(RETRY_MAX_DELAY_MS, RETRY_BASE_DELAY_MS * 2 ** failureCount);
    return Math.round(ceiling / 2 + random() * (ceiling / 2));
  };
}

export const retryDelay = createRetryDelay();
