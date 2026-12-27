import { z } from 'zod';

/**
 * Contrato de la Edge Function `export-my-data` (T9.6, ADR 0091): prepara y entrega una copia de los datos de quien llama, con su sesión.
 *
 *   `prepare`   prepara UN archivo de la copia (la crea si no hay una vigente) y dice por dónde va. Se llama hasta que `expiresAt` tiene fecha:
 *               entonces está lista. Si ya lo estaba no hace nada, y si una llamada falla, la siguiente sigue por ese mismo archivo.
 *   `download`  una URL firmada de un archivo de la copia lista. El 1 son los datos; del 2 en adelante, las fotos.
 *
 * Reglas de `shared/contracts` (ADR 0007): solo `zod` y otros contratos, imports relativos con `.ts`.
 */

/** Lo que dura la URL de descarga, en segundos: lo justo para que el navegador la abra. Una descarga empezada no se corta. */
export const EXPORT_URL_TTL_SECONDS = 300;

export const exportMyDataRequestSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('prepare') }),
  z.object({ action: z.literal('download'), file: z.number().int().min(1).max(32767) }),
]);

export const dataExportSchema = z.object({
  /** Archivos preparados. */
  files: z.number().int().nonnegative(),
  /** Hasta cuándo se puede descargar, o `null` si aún se está preparando. */
  expiresAt: z.iso.datetime({ offset: true }).nullable(),
});

export const exportDownloadSchema = z.object({
  /** URL firmada de Storage: es una credencial al portador hasta que caduca. No se guarda ni se registra. */
  url: z.url(),
  expiresInSeconds: z.number().int().positive(),
});

/**
 * Los códigos de error de la función, del catálogo de la app (`ERROR_CATALOG`, ADR 0018):
 *
 *   validation    la petición no es una POST con una de las dos acciones
 *   auth          falta la sesión, caducó o no es de un usuario
 *   forbidden     la cuenta ya no existe
 *   not_found     no hay una copia lista, caducó o no tiene ese archivo
 *   rate_limited  demasiadas copias seguidas
 *   server        fallo de la función, de la base de datos o de Storage
 */
export const EXPORT_MY_DATA_ERROR_CODES = [
  'validation',
  'auth',
  'forbidden',
  'not_found',
  'rate_limited',
  'server',
] as const;

export const exportMyDataErrorSchema = z.object({
  error: z.object({
    code: z.enum(EXPORT_MY_DATA_ERROR_CODES),
    message: z.string(),
  }),
});

export type ExportMyDataRequest = z.infer<typeof exportMyDataRequestSchema>;
export type DataExport = z.infer<typeof dataExportSchema>;
export type ExportMyDataErrorCode = (typeof EXPORT_MY_DATA_ERROR_CODES)[number];
