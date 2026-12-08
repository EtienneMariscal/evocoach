/** La primera espera tras un fallo pasajero. */
export const BACKOFF_BASE_MS = 2_000;
/** Ninguna espera pasa de 5 minutos: con el móvil sin red días enteros, al volver la red sale en pocos minutos. */
export const BACKOFF_MAX_MS = 5 * 60 * 1000;

/**
 * Cuánto esperar antes del siguiente intento, con `attempts` fallos ya (1 tras el primero): 2 s, 4 s, 8 s… con tope de 5 min y
 * «jitter» (entre la mitad y el total del tiempo), para que muchos móviles que recuperan la red a la vez no vuelvan a la vez.
 * `random` se inyecta en las pruebas. Menos de un fallo cuenta como el primero.
 */
export function backoffDelayMs(attempts: number, random: () => number = Math.random): number {
  const exponent = Math.max(0, Math.floor(attempts) - 1);
  const ceiling = Math.min(BACKOFF_MAX_MS, BACKOFF_BASE_MS * 2 ** exponent);
  return Math.round(ceiling / 2 + random() * (ceiling / 2));
}
