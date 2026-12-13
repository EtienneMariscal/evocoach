/**
 * Los topes de una foto de progreso (plan §8.1 y §7.2, ADR 0058). TypeScript puro: no sabe de cámaras ni de ficheros, solo de números.
 */

/** El lado mayor de la foto, en píxeles: lo que pasa se reduce al cargarla (plan §8.1: «≤1600 px»). */
export const PHOTO_MAX_EDGE_PX = 1600;

/**
 * Lo que pesa como mucho una foto ya preparada, en bytes (plan §8.1: «≤ 600 KB»). Se cuenta en kilobytes de 1000 bytes (el tope
 * más estricto de los dos posibles), de modo que lo que cabe aquí cabe también en 600 KiB.
 */
export const PHOTO_MAX_BYTES = 600_000;

/**
 * Las calidades JPEG que se prueban, de la mejor a la peor: se queda la primera que cabe en `PHOTO_MAX_BYTES`. Una foto de 1600 px
 * suele caber ya con la primera; la lista existe para las de mucho detalle (ruido de poca luz) que no.
 */
export const PHOTO_JPEG_QUALITIES: readonly number[] = [0.8, 0.7, 0.6, 0.5, 0.4];

/** `true` si una foto con este peso cabe en el tope. Un peso no válido (0, negativo, NaN) no cabe: no se fía de lo que no se midió. */
export function isWithinPhotoBudget(bytes: number): boolean {
  return bytes > 0 && bytes <= PHOTO_MAX_BYTES;
}

/** Lo que pesa, en kilobytes (de 1000 bytes) y redondeado hacia arriba, para enseñarlo: «412 KB». Nunca dice 0 de algo que pesa. */
export function photoKilobytes(bytes: number): number {
  return Math.max(1, Math.ceil(bytes / 1000));
}

/** De dónde sale la foto: la cámara o el selector de la galería. */
export type PhotoSource = 'camera' | 'library';

/** Una foto ya reducida y sin metadatos: dónde está su fichero (en la caché de la app), lo que mide y lo que pesa en bytes. */
export type PreparedPhoto = {
  readonly uri: string;
  readonly width: number;
  readonly height: number;
  readonly bytes: number;
};
