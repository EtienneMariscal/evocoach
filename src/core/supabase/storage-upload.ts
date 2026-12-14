import { File, UploadType } from 'expo-file-system';

import { getEnv } from '@/core/config';
import { AppError, mapSupabaseError } from '@/core/errors';

import { getSupabase } from './client';
import { UploadCancelledError } from './upload-cancelled-error';

export { UploadCancelledError };

/** Cuánto lleva enviado un archivo: `sentBytes` de `totalBytes` (el total incluye lo que añada el protocolo, si algo). */
export type UploadProgress = { readonly sentBytes: number; readonly totalBytes: number };

/** `uploaded` si el archivo se ha subido; `already_exists` si ya había uno con esa ruta (una subida anterior que sí llegó). */
export type UploadOutcome = 'uploaded' | 'already_exists';

export type StorageUpload = {
  readonly bucket: string;
  /** La ruta del objeto dentro del bucket (`{cliente}/{foto}.jpg`); cada trozo se codifica para la URL. */
  readonly path: string;
  /** El archivo local, `file://`. */
  readonly fileUri: string;
  /** Lo que Storage guarda como tipo y lo que el bucket comprueba (`image/jpeg`). Va en la cabecera: la subida binaria no la pone sola. */
  readonly contentType: string;
  readonly onProgress?: (progress: UploadProgress) => void;
  readonly signal?: AbortSignal;
};

const SUCCESS_MIN = 200;
const SUCCESS_MAX = 299;
const BAD_REQUEST = 400;
const CONFLICT = 409;
const ERROR_MIN = 400;
const ERROR_MAX = 599;
const DUPLICATE_CODES: ReadonlySet<string> = new Set(['ResourceAlreadyExists', 'KeyAlreadyExists']);

/**
 * El estado HTTP REAL de un fallo de Storage. Storage responde a menudo con HTTP 400 y el estado de verdad en el cuerpo
 * (`{"statusCode":"409","error":"Duplicate",…}` para «ya existe»; lo mismo con 403 o 413: docs de Supabase, «standard uploads»),
 * o con el nombre o el código del error en lugar de un número. Solo se mira el cuerpo cuando el estado es 400: cualquier otro
 * estado es el que dice. Un cuerpo que no es JSON, o sin nada de eso, deja el 400.
 */
function effectiveStatus(status: number, body: string): number {
  if (status !== BAD_REQUEST) {
    return status;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return status;
  }
  if (typeof parsed !== 'object' || parsed === null) {
    return status;
  }
  const { statusCode, error, code } = parsed as Record<string, unknown>;
  const inBody = Number(statusCode);
  if (Number.isInteger(inBody) && inBody >= ERROR_MIN && inBody <= ERROR_MAX) {
    return inBody;
  }
  return error === 'Duplicate' || (typeof code === 'string' && DUPLICATE_CODES.has(code))
    ? CONFLICT
    : status;
}

/** La URL del objeto en la API de Storage del proyecto. */
function objectUrl(baseUrl: string, bucket: string, path: string): string {
  const encoded = path.split('/').map(encodeURIComponent).join('/');
  return `${baseUrl.replace(/\/+$/, '')}/storage/v1/object/${encodeURIComponent(bucket)}/${encoded}`;
}

/**
 * Sube un archivo local a un bucket privado de Supabase Storage CON progreso (T7.2, ADR 0059). `supabase-js` no da progreso ni
 * lee de disco en streaming: aquí la subida la hace `expo-file-system` (el archivo se envía desde el disco, sin pasar entero por la
 * memoria de JS) contra la API REST de Storage, con la sesión de la persona (`Authorization`) y la clave pública (`apikey`), de modo
 * que la RLS de `storage.objects` es la misma que con `supabase-js`. Sin `upsert`: la ruta es de un solo uso.
 *
 * Lanza `AppError` (`auth` sin sesión, `not_found` si el archivo ya no está, `network` si la petición no llegó, y el que
 * corresponda al estado HTTP: 401 `auth`, 403 `forbidden`, 413 `validation`, 5xx `server`…) y `UploadCancelledError` si se canceló.
 * Nunca guarda ni repite el mensaje del servidor.
 */
export async function uploadToStorage(upload: StorageUpload): Promise<UploadOutcome> {
  const { data, error } = await getSupabase().auth.getSession();
  if (error !== null) {
    throw mapSupabaseError(error);
  }
  if (data.session === null) {
    throw new AppError('auth');
  }
  const file = new File(upload.fileUri);
  if (!file.exists) {
    throw new AppError('not_found');
  }
  const env = getEnv();

  let result: Awaited<ReturnType<File['upload']>>;
  try {
    result = await file.upload(
      objectUrl(env.EXPO_PUBLIC_SUPABASE_URL, upload.bucket, upload.path),
      {
        httpMethod: 'POST',
        uploadType: UploadType.BINARY_CONTENT,
        headers: {
          apikey: env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
          Authorization: `Bearer ${data.session.access_token}`,
          'Content-Type': upload.contentType,
        },
        ...(upload.onProgress === undefined
          ? null
          : {
              onProgress: ({ bytesSent, totalBytes }) => {
                upload.onProgress?.({ sentBytes: bytesSent, totalBytes });
              },
            }),
        ...(upload.signal === undefined ? null : { signal: upload.signal }),
      },
    );
  } catch (caught) {
    if (upload.signal?.aborted === true) {
      throw new UploadCancelledError();
    }
    // `expo-file-system` solo rechaza si no pudo leer el archivo, si la petición no llegó o si se canceló: lo que se puede
    // arreglar volviendo a intentarlo es la red. Del error solo se guarda su clase (puede llevar rutas del dispositivo).
    throw new AppError('network', {
      source: 'network',
      name: caught instanceof Error ? caught.name : undefined,
    });
  }

  if (result.status >= SUCCESS_MIN && result.status <= SUCCESS_MAX) {
    return 'uploaded';
  }
  const status = effectiveStatus(result.status, result.body);
  if (status === CONFLICT) {
    return 'already_exists';
  }
  throw mapSupabaseError({ name: 'StorageApiError', status });
}
