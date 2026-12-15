import type { PhotoPose } from './photo-rules';

/**
 * La galería de fotos de progreso del cliente (T7.4, ADR 0061). TypeScript puro: el orden, el filtro por postura, la pareja del
 * comparador y cuánto vale una URL firmada. No sabe de Supabase ni de pantallas.
 */

/** Una foto de progreso ya guardada (la fila de `progress_photos`; el archivo está en el bucket privado). */
export type ProgressPhoto = {
  readonly id: string;
  /** El día de la foto (`YYYY-MM-DD`, el que eligió quien la hizo). */
  readonly localDate: string;
  readonly pose: PhotoPose;
  /** `{id del cliente}/{id de la foto}.jpg` dentro del bucket (restricción de la base de datos). */
  readonly storagePath: string;
  readonly width: number;
  readonly height: number;
  readonly sizeBytes: number;
};

/** Cuántas fotos se leen como mucho (las más recientes): sin paginar, como la lista de clientes (ADR 0033). */
export const PHOTO_LIST_LIMIT = 200;

/**
 * Cuánto dura la URL firmada con que la persona ve SUS fotos (en segundos). Más que los 60 s de `photo-access` (ADR 0060), que es la
 * del profesional: una galería pide cada miniatura cuando aparece en pantalla y una URL de 60 s caducaría con la lista a medio
 * recorrer. Es una credencial al portador de una foto de salud de la propia persona: no se guarda en disco ni se registra.
 */
export const PHOTO_URL_TTL_SECONDS = 600;

/** Cuánto antes de caducar se deja de usar una URL y se pide otra (en segundos): que no caduque mientras la imagen se descarga. */
export const PHOTO_URL_REFRESH_MARGIN_SECONDS = 60;

/**
 * Cuánto tiempo sirve una URL leída (en milisegundos): hasta que quede el margen para caducar. Es también su `staleTime`: pasado
 * esto la consulta se considera vieja y TanStack Query la vuelve a pedir al abrir la foto, justo cuando ya no se puede usar.
 */
export const PHOTO_URL_STALE_MS = (PHOTO_URL_TTL_SECONDS - PHOTO_URL_REFRESH_MARGIN_SECONDS) * 1000;

/** `true` si `a` es más antigua que `b`: por el día y, con el mismo día, por el id (UUIDv7: el que se hizo después va más tarde). */
function isOlder(a: ProgressPhoto, b: ProgressPhoto): boolean {
  if (a.localDate !== b.localDate) {
    return a.localDate < b.localDate;
  }
  return a.id < b.id;
}

/** De la más reciente a la más antigua (la galería enseña lo último primero). No modifica la lista que recibe. */
export function sortPhotos(photos: readonly ProgressPhoto[]): ProgressPhoto[] {
  return [...photos].sort((a, b) => {
    if (isOlder(a, b)) {
      return 1;
    }
    return isOlder(b, a) ? -1 : 0;
  });
}

/** El filtro de la galería: una postura o todas. */
export type PoseFilter = PhotoPose | 'all';

/** Las fotos de esa postura (o todas), en el mismo orden en que llegan. */
export function filterByPose(photos: readonly ProgressPhoto[], pose: PoseFilter): ProgressPhoto[] {
  return pose === 'all' ? [...photos] : photos.filter((photo) => photo.pose === pose);
}

/** Cuántas fotos hay de cada postura (0 si ninguna), para enseñarlo en el filtro. */
export function countByPose(photos: readonly ProgressPhoto[]): Record<PhotoPose, number> {
  const counts: Record<PhotoPose, number> = { front: 0, side: 0, back: 0 };
  for (const photo of photos) {
    counts[photo.pose] += 1;
  }
  return counts;
}

/**
 * Con qué fotos se puede comparar `photo`: las OTRAS de la misma postura (comparar de frente con de espaldas no dice nada), la más
 * reciente primero.
 */
export function comparisonCandidates(
  photo: ProgressPhoto,
  photos: readonly ProgressPhoto[],
): ProgressPhoto[] {
  return sortPhotos(photos.filter((other) => other.id !== photo.id && other.pose === photo.pose));
}

/**
 * La pareja que se propone al abrir el comparador: lo habitual es ver cuánto se ha cambiado desde el principio, así que una foto
 * se compara con la MÁS ANTIGUA de las demás; si ya es la más antigua, con la más reciente. `candidates` son los de
 * `comparisonCandidates` (de la más reciente a la más antigua). Sin candidatos no hay pareja.
 */
export function defaultCompanion(
  photo: ProgressPhoto,
  candidates: readonly ProgressPhoto[],
): ProgressPhoto | null {
  const newest = candidates[0];
  const oldest = candidates[candidates.length - 1];
  if (newest === undefined || oldest === undefined) {
    return null;
  }
  return isOlder(photo, oldest) ? newest : oldest;
}

/** «Antes» y «después» de dos fotos, la reciba en el orden que la reciba: la anterior va a la izquierda. */
export function orderForComparison(
  a: ProgressPhoto,
  b: ProgressPhoto,
): { readonly before: ProgressPhoto; readonly after: ProgressPhoto } {
  return isOlder(b, a) ? { before: b, after: a } : { before: a, after: b };
}

/**
 * `true` si una URL firmada leída a las `updatedAt` (ms) sigue sirviendo a las `now`: hasta `PHOTO_URL_REFRESH_MARGIN_SECONDS` antes
 * de que caduque. Una hora de lectura sin sentido (0, que es «no se ha leído nunca», o posterior a `now` si el reloj retrocedió)
 * no se fía: es mejor pedir otra URL que enseñar una rota.
 */
export function isUrlUsable(updatedAt: number, now: number): boolean {
  if (!(updatedAt > 0) || updatedAt > now) {
    return false;
  }
  return now - updatedAt < PHOTO_URL_STALE_MS;
}
