import { z } from 'zod';

import { localDateSchema } from './common.ts';

/**
 * Contrato de prueba del spike T0.11: lo importan la app (Jest y Metro) y la Edge Function
 * `contracts-ping`. Solo existe para demostrar que un mismo esquema Zod sirve a ambos lados.
 */

export const pingRequestSchema = z.object({
  message: z.string().min(1).max(100),
  localDate: localDateSchema,
});

export const pingResponseSchema = z.object({
  ok: z.literal(true),
  echo: z.string(),
  localDate: localDateSchema,
  runtime: z.string(),
});

export type PingRequest = z.infer<typeof pingRequestSchema>;
export type PingResponse = z.infer<typeof pingResponseSchema>;
