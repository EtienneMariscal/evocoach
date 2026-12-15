import { photoAccessResponseSchema, type PhotoAccessRequest } from '@contracts/photo-access';

import { AppError } from '@/core/errors';
import { getSupabase } from '@/core/supabase';
import { execute } from '@/core/supabase/execute';

/**
 * El único camino por el que el profesional ve el ARCHIVO de una foto de su cliente (T7.5, ADR 0062): la Edge Function
 * `photo-access` (ADR 0060), que con la sesión de quien pide comprueba vínculo y consentimiento, deja constancia en
 * `access_logs` y devuelve una URL firmada de 60 s. **Cada llamada es un acceso registrado**: quien llama lo pide cuando la
 * persona abre la foto, no antes.
 *
 * La petición lleva SOLO el id de la foto: la ruta del archivo la saca la función de la base de datos, nunca de quien llama.
 * Los fallos de la función llegan por su estado HTTP (`mapSupabaseError`: 401 `auth`, 403 `forbidden`, 404 `not_found`, 429
 * `rate_limited`, 400 `validation`, 5xx `server`), sin su mensaje. Una respuesta que no es la del contrato compartido es `unknown`.
 * La URL es una credencial al portador durante 60 s: quien la recibe no la guarda en disco ni la registra.
 */
export const photoAccessRepository = {
  async signedUrl(photoId: string): Promise<string> {
    const body: PhotoAccessRequest = { photoId };
    const data = await execute(() => getSupabase().functions.invoke('photo-access', { body }));
    const reply = photoAccessResponseSchema.safeParse(data);
    if (!reply.success) {
      throw new AppError('unknown');
    }
    return reply.data.url;
  },
};
