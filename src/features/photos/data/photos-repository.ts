import { AppError } from '@/core/errors';
import { logger } from '@/core/logging';
import { getSupabase } from '@/core/supabase';
import { execute } from '@/core/supabase/execute';
import { uploadToStorage, type UploadProgress } from '@/core/supabase/storage-upload';

import type { PhotoDetails } from '../domain/photo-form';
import {
  PHOTO_BUCKET,
  PHOTO_CONTENT_TYPE,
  photoStoragePath,
  type PreparedPhoto,
} from '../domain/photo-rules';

/** Lo que hace falta para guardar una foto ya preparada en la cuenta. */
export type SavePhotoInput = {
  readonly clientId: string;
  /**
   * El id de la foto: lo pone quien llama y NO cambia al reintentar. Es el nombre del archivo y la clave de la fila, de modo que
   * repetir un guardado que ya llegó (la respuesta se perdió, o falló solo la segunda mitad) no duplica nada.
   */
  readonly photoId: string;
  readonly photo: PreparedPhoto;
  readonly details: PhotoDetails;
  readonly onProgress?: (progress: UploadProgress) => void;
  /** Cancela la subida del archivo (quien lanza el guardado se va de la pantalla). */
  readonly signal?: AbortSignal;
};

/** El código de PostgreSQL de «clave repetida»: la fila de esa foto ya existe. */
const UNIQUE_VIOLATION = '23505';

async function insertRow(input: SavePhotoInput, path: string): Promise<void> {
  try {
    await execute(() =>
      getSupabase().from('progress_photos').insert({
        id: input.photoId,
        client_id: input.clientId,
        local_date: input.details.localDate,
        pose: input.details.pose,
        storage_path: path,
        width: input.photo.width,
        height: input.photo.height,
        size_bytes: input.photo.bytes,
      }),
    );
  } catch (error) {
    // La fila de ESTA foto ya estaba (un intento anterior sí llegó): el guardado está hecho.
    if (error instanceof AppError && error.cause?.code === UNIQUE_VIOLATION) {
      return;
    }
    throw error;
  }
}

/** Quita el archivo que se subió y se quedó sin fila. Es un barrido de buena fe: si falla, solo se anota (T9.5 barre los huérfanos). */
async function removeOrphan(path: string): Promise<void> {
  try {
    const { error } = await getSupabase().storage.from(PHOTO_BUCKET).remove([path]);
    if (error !== null) {
      logger.warn('photos.orphan_cleanup_failed', error);
    }
  } catch (error) {
    logger.warn('photos.orphan_cleanup_failed', error);
  }
}

/**
 * Las fotos de progreso en la cuenta (T7.2, ADR 0059). Guardar es DOS pasos que no son una transacción: el archivo en el bucket
 * privado `progress-photos` (con progreso) y su fila de metadatos en `progress_photos`. Por eso es idempotente: con el mismo
 * `photoId`, un archivo ya subido (`already_exists`) o una fila ya escrita (clave repetida) cuentan como hechos y se sigue por lo que
 * falte. Si la fila falla por algo que repetir no arregla, el archivo se retira para no dejar una foto sin fila.
 *
 * Lanza `AppError` (red, sesión, `forbidden`, `validation`…) o `UploadCancelledError` si se canceló con `signal`.
 */
export const photosRepository = {
  async save(input: SavePhotoInput): Promise<void> {
    const path = photoStoragePath(input.clientId, input.photoId);
    await uploadToStorage({
      bucket: PHOTO_BUCKET,
      path,
      fileUri: input.photo.uri,
      contentType: PHOTO_CONTENT_TYPE,
      ...(input.onProgress === undefined ? null : { onProgress: input.onProgress }),
      ...(input.signal === undefined ? null : { signal: input.signal }),
    });
    try {
      await insertRow(input, path);
    } catch (error) {
      if (error instanceof AppError && !error.retryable) {
        await removeOrphan(path);
      }
      throw error;
    }
  },
};
