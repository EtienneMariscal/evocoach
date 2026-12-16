import type { QueryClient } from '@tanstack/react-query';
import { z } from 'zod';

import type { AnswerFields } from '../domain/answers';
import { checkinDraftKey } from './use-checkins';

/**
 * El borrador local del check-in (T7.9, ADR 0066): lo que el cliente lleva respondido y aún no ha enviado. Vive en la caché de
 * consultas de la cuenta (una consulta SIN lectura: solo se escribe y se lee a mano), y por eso se guarda, cifrado y por cuenta,
 * en el volcado a disco de T6.7: sobrevive a cerrar la pantalla y a reiniciar la app, sin red, y se va con la cuenta (cierre de
 * sesión y cambio de cuenta vacían esa caché). Hay UN borrador por cuenta: el del check-in pendiente.
 *
 * Lo guardado viene del disco y puede ser cualquier cosa: aquí solo se comprueba que es de ESE check-in; `fieldsFromDraft` (dominio)
 * se queda con lo que tiene la forma de cada pregunta. Nunca se registra su contenido (son respuestas de salud).
 */
const draftSchema = z.object({
  checkinId: z.string(),
  fields: z.record(z.string(), z.unknown()),
});

/** Los campos guardados del check-in `checkinId`, tal como se guardaron, o `null` si no hay borrador de ese check-in. */
export function readCheckinDraft(
  queryClient: QueryClient,
  userId: string,
  checkinId: string,
): Record<string, unknown> | null {
  const draft = draftSchema.safeParse(queryClient.getQueryData(checkinDraftKey(userId)));
  return draft.success && draft.data.checkinId === checkinId ? draft.data.fields : null;
}

/** Guarda lo respondido hasta ahora (sustituye al borrador anterior). */
export function saveCheckinDraft(
  queryClient: QueryClient,
  userId: string,
  checkinId: string,
  fields: AnswerFields,
): void {
  queryClient.setQueryData(checkinDraftKey(userId), { checkinId, fields });
}

/** Borra el borrador (al enviar el check-in). Quita la consulta, así que el siguiente volcado a disco ya no lo lleva. */
export function clearCheckinDraft(queryClient: QueryClient, userId: string): void {
  queryClient.removeQueries({ queryKey: checkinDraftKey(userId), exact: true });
}
