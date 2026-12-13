import { AppError } from '@/core/errors';
import {
  deletePhotoFile,
  ensureCameraAccess,
  openAppSettings,
  openPhotoEncoder,
  pickPhoto,
  type PickedPhoto,
} from '@/core/media';

import {
  isWithinPhotoBudget,
  PHOTO_JPEG_QUALITIES,
  PHOTO_MAX_EDGE_PX,
  type PhotoSource,
  type PreparedPhoto,
} from '../domain/photo-rules';

/**
 * Cómo acaba el intento de conseguir una foto. La cámara sin permiso NO es un fallo (la persona decidió algo): `camera_denied`
 * (se puede volver a preguntar) o `camera_blocked` (solo desde los ajustes del móvil). Volverse atrás sin elegir es `canceled`.
 */
export type CaptureOutcome =
  | { readonly kind: 'ready'; readonly photo: PreparedPhoto }
  | { readonly kind: 'canceled' }
  | { readonly kind: 'camera_denied' }
  | { readonly kind: 'camera_blocked' };

/** Reduce y recodifica la foto probando calidades de mejor a peor hasta que cabe; los intentos que no caben se borran. */
async function encodeWithinBudget(picked: PickedPhoto): Promise<PreparedPhoto> {
  const encoder = await openPhotoEncoder(picked, PHOTO_MAX_EDGE_PX);
  try {
    for (const quality of PHOTO_JPEG_QUALITIES) {
      const encoded = await encoder.save(quality);
      if (isWithinPhotoBudget(encoded.bytes)) {
        return encoded;
      }
      deletePhotoFile(encoded.uri);
    }
    throw new AppError('photo_too_large');
  } finally {
    encoder.close();
  }
}

/**
 * Las fotos de progreso del dispositivo (T7.1, ADR 0058): hacerla con la cámara o elegirla de la galería y dejarla lista (lado
 * mayor ≤ 1600 px, JPEG ≤ 600 KB, sin ubicación ni datos de la cámara). Aún no sale del móvil: guardarla en la cuenta es T7.2.
 * Lanza `AppError` (`photo_unavailable`, `photo_processing_failed`, `photo_too_large`).
 */
export const photoCapture = {
  async prepare(source: PhotoSource): Promise<CaptureOutcome> {
    if (source === 'camera') {
      const access = await ensureCameraAccess();
      if (access !== 'granted') {
        return { kind: access === 'blocked' ? 'camera_blocked' : 'camera_denied' };
      }
    }
    const picked = await pickPhoto(source);
    if (picked === null) {
      return { kind: 'canceled' };
    }
    try {
      return { kind: 'ready', photo: await encodeWithinBudget(picked) };
    } finally {
      // La original del selector lleva ubicación y datos de la cámara: no se queda en la caché pase lo que pase.
      deletePhotoFile(picked.uri);
    }
  },

  /** Borra el fichero de una foto preparada que ya no se va a usar (se cambia por otra, se descarta o se sale de la pantalla). */
  discard(photo: PreparedPhoto): void {
    deletePhotoFile(photo.uri);
  },

  /** Abre los ajustes de la app: es donde se desbloquea una cámara denegada para siempre. */
  openSettings(): Promise<void> {
    return openAppSettings();
  },
};
