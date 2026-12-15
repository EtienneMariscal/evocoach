import { z } from 'zod';

import { AppError } from '@/core/errors';
import { logger } from '@/core/logging';
import { getSupabase } from '@/core/supabase';
import { execute } from '@/core/supabase/execute';
import { uploadToStorage, type UploadProgress } from '@/core/supabase/storage-upload';

import type { PhotoDetails } from '../domain/photo-form';
import {
  PHOTO_LIST_LIMIT,
  PHOTO_URL_TTL_SECONDS,
  type ProgressPhoto,
} from '../domain/photo-gallery';
import {
  PHOTO_BUCKET,
  PHOTO_CONTENT_TYPE,
  PHOTO_POSES,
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

/** Lo que lee la galería de cada fila (sin `created_at` ni `client_id`: ni se enseñan ni hacen falta). */
const photoRow = z.object({
  id: z.string(),
  local_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  pose: z.enum(PHOTO_POSES),
  storage_path: z.string(),
  width: z.number().int(),
  height: z.number().int(),
  size_bytes: z.number().int(),
});

/** La respuesta de `createSignedUrl`: solo hace falta la URL, y tiene que serlo. */
const signedUrlReply = z.object({ signedUrl: z.url() });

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
 *
 * La galería (T7.4, ADR 0061) lee, firma y borra con la sesión de la propia persona, bajo la RLS de `progress_photos` y de
 * `storage.objects` (migraciones 008 y 013: solo el dueño de la carpeta lee y borra):
 *   - `list(clientId)`: sus fotos, la más reciente primero y hasta `PHOTO_LIST_LIMIT`. Pide el cliente de forma explícita.
 *   - `signedUrl(storagePath)`: una URL firmada de `PHOTO_URL_TTL_SECONDS` para VER el archivo. Es una credencial al portador:
 *     quien la pide no la guarda en disco ni la registra.
 *   - `remove({ clientId, photoId })`: borra el archivo y DESPUÉS la fila. Si falla entre los dos pasos, la foto sigue en la
 *     galería (con la fila) y repetir el borrado funciona (un archivo o una fila que ya no están no son un fallo); al revés
 *     quedaría un archivo de salud sin fila, fuera de la galería y sin forma de quitarlo desde la app (lo barrería T9.5).
 */
export const photosRepository = {
  async list(clientId: string): Promise<readonly ProgressPhoto[]> {
    const data = await execute(() =>
      getSupabase()
        .from('progress_photos')
        .select('id, local_date, pose, storage_path, width, height, size_bytes')
        .eq('client_id', clientId)
        .order('local_date', { ascending: false })
        .order('id', { ascending: false })
        .limit(PHOTO_LIST_LIMIT),
    );
    const rows = z.array(photoRow).safeParse(data);
    if (!rows.success) {
      throw new AppError('unknown');
    }
    return rows.data.map((row) => ({
      id: row.id,
      localDate: row.local_date,
      pose: row.pose,
      storagePath: row.storage_path,
      width: row.width,
      height: row.height,
      sizeBytes: row.size_bytes,
    }));
  },

  async signedUrl(storagePath: string): Promise<string> {
    const data = await execute(() =>
      getSupabase().storage.from(PHOTO_BUCKET).createSignedUrl(storagePath, PHOTO_URL_TTL_SECONDS),
    );
    const reply = signedUrlReply.safeParse(data);
    if (!reply.success) {
      throw new AppError('unknown');
    }
    return reply.data.signedUrl;
  },

  async remove(input: { readonly clientId: string; readonly photoId: string }): Promise<void> {
    // La ruta sale de los ids (la misma que exige la base de datos), no de lo que se leyó de la lista.
    const path = photoStoragePath(input.clientId, input.photoId);
    await execute(() => getSupabase().storage.from(PHOTO_BUCKET).remove([path]));
    await execute(() =>
      getSupabase()
        .from('progress_photos')
        .delete()
        .eq('id', input.photoId)
        .eq('client_id', input.clientId),
    );
  },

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
