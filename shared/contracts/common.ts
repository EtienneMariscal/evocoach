import { z } from 'zod';

/**
 * Piezas comunes de los contratos entre la app y las Edge Functions.
 *
 * Reglas (ADR 0007): este directorio solo importa `zod` y otros ficheros de `shared/contracts`.
 * Nada de React, React Native, Expo, Supabase ni APIs de Node o Deno. Los imports relativos llevan
 * la extensión `.ts`, que es lo que exige Deno.
 */

/** Fecha "de día" (`local_date`): `YYYY-MM-DD`, sin zona horaria. */
export const localDateSchema = z.iso.date();

/** Forma estable de error de las Edge Functions: `{ error: { code, message } }`. */
export const apiErrorSchema = z.object({
  error: z.object({
    code: z.string().min(1),
    message: z.string(),
  }),
});

export type ApiError = z.infer<typeof apiErrorSchema>;
