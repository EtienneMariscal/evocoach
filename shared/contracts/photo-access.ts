import { z } from 'zod';

/**
 * Contrato de la Edge Function `photo-access` (T7.3, ADR 0060): entrega una URL firmada y de vida corta para ver UNA foto de
 * progreso. La llaman la app del cliente y la del profesional con su sesión (`functions.invoke`).
 *
 * La petición lleva solo el id de la foto. La ruta del archivo NUNCA la manda quien llama: la función la saca de la base de datos
 * (`request_photo_access`, que comprueba vínculo y consentimiento, y registra el acceso). Reglas de `shared/contracts` (ADR 0007):
 * solo `zod` y otros contratos, imports relativos con `.ts`.
 */

/** Lo que dura la URL firmada, en segundos: lo justo para que la pantalla la abra. Pasado ese tiempo hay que pedir otra. */
export const PHOTO_ACCESS_URL_TTL_SECONDS = 60;

export const photoAccessRequestSchema = z.object({
  /** Id de la fila de `progress_photos` (UUIDv7 del dispositivo del cliente). */
  photoId: z.uuid(),
});

export const photoAccessResponseSchema = z.object({
  /** URL firmada de Storage: es una credencial al portador hasta que caduca. No se guarda ni se registra. */
  url: z.url(),
  expiresInSeconds: z.number().int().positive(),
});

/**
 * Los códigos de error de la función. Son del catálogo de errores de la app (`ERROR_CATALOG`, ADR 0018): la pantalla enseña el
 * texto del código, nunca el mensaje.
 *
 *   validation    la petición no es una POST con `{ photoId }` válido
 *   auth          falta la sesión, caducó o no es de un usuario
 *   forbidden     la foto no existe, no es suya o su dueño no la comparte con quien la pide (no se distingue)
 *   not_found     la foto existe y se puede ver, pero su archivo no está en Storage
 *   rate_limited  demasiadas firmas seguidas (120 cada 10 minutos por usuario)
 *   server        fallo de la función, de la base de datos o de Storage
 */
export const PHOTO_ACCESS_ERROR_CODES = [
  'validation',
  'auth',
  'forbidden',
  'not_found',
  'rate_limited',
  'server',
] as const;

export const photoAccessErrorCodeSchema = z.enum(PHOTO_ACCESS_ERROR_CODES);

/** Misma forma que `apiErrorSchema` (`common.ts`) con los códigos cerrados de esta función. */
export const photoAccessErrorSchema = z.object({
  error: z.object({
    code: photoAccessErrorCodeSchema,
    message: z.string(),
  }),
});

export type PhotoAccessRequest = z.infer<typeof photoAccessRequestSchema>;
export type PhotoAccessResponse = z.infer<typeof photoAccessResponseSchema>;
export type PhotoAccessErrorCode = z.infer<typeof photoAccessErrorCodeSchema>;
export type PhotoAccessError = z.infer<typeof photoAccessErrorSchema>;
