import { z } from 'zod';

import { AppError } from '@/core/errors';
import { enqueueSyncWrite } from '@/core/offline';
import { getSupabase } from '@/core/supabase';
import { execute } from '@/core/supabase/execute';

import type { Answer } from '../domain/answers';
import type { PendingCheckin } from '../domain/pending-checkin';
import { CHECKIN_COLUMNS, checkinRow, toPendingCheckin } from './pending-checkin-row';
import { QUESTION_COLUMNS } from './question-row';

const linkRow = z.object({ professional_id: z.string() });

/** Lo que hace falta para enviar un check-in. La hora la pone el dispositivo al tocar «Enviar». */
export type SubmitCheckinInput = {
  readonly clientId: string;
  readonly checkinId: string;
  readonly answers: readonly Answer[];
  /** ISO 8601: cuándo lo envió el cliente (el servidor la acota a «ahora»). */
  readonly submittedAt: string;
};

/**
 * Lo que el cliente hace con su check-in (T7.9, ADR 0066). La lectura son consultas directas bajo RLS; el envío GUARDA la operación
 * en la cola del dispositivo y la manda a la RPC `submit_checkin` (migración 022). Todo lanza `AppError` (nunca el mensaje del
 * servidor).
 *   - `pending(userId)`: el check-in pendiente MÁS RECIENTE del vínculo activo del cliente con las preguntas vigentes de su
 *     cuestionario, o `null`. Lo mismo que `get_client_snapshot` (que lo siembra en la caché): la RLS deja leer también los de un
 *     vínculo terminado, así que se pide el profesional del vínculo activo y solo sus check-ins. Tres lecturas pequeñas y en orden
 *     (vínculo, check-in, preguntas): cada una depende de la anterior y las dos primeras ya cortan cuando no hay nada.
 *   - `submit(input)`: guarda el envío en la cola. Resuelve cuando está GUARDADO en el dispositivo (sin red, espera allí y sale al
 *     volver la conexión), no cuando llegó al servidor; lanza `local_storage` si no se pudo guardar. Repetirlo es inocuo: si el
 *     servidor ya lo tiene, `already_submitted` se trata como hecho. Un rechazo definitivo (`validation`, `not_linked`…) NO llega aquí:
 *     deja la fila en `failed` y se ve en la pantalla de pendientes (T6.9).
 */
export const clientCheckinRepository = {
  async pending(userId: string): Promise<PendingCheckin | null> {
    const links = z
      .array(linkRow)
      .safeParse(
        await execute(() =>
          getSupabase()
            .from('client_links')
            .select('professional_id')
            .eq('client_id', userId)
            .eq('status', 'active')
            .limit(1),
        ),
      );
    if (!links.success) {
      throw new AppError('unknown');
    }
    const professionalId = links.data[0]?.professional_id;
    if (professionalId === undefined) {
      return null;
    }

    const checkins = z
      .array(checkinRow)
      .safeParse(
        await execute(() =>
          getSupabase()
            .from('checkins')
            .select(CHECKIN_COLUMNS)
            .eq('client_id', userId)
            .eq('professional_id', professionalId)
            .eq('status', 'pending')
            .order('due_on', { ascending: false })
            .limit(1),
        ),
      );
    if (!checkins.success) {
      throw new AppError('unknown');
    }
    const checkin = checkins.data[0];
    if (checkin === undefined) {
      return null;
    }

    const questions = await execute(() =>
      getSupabase()
        .from('checkin_questions')
        .select(QUESTION_COLUMNS)
        .eq('template_id', checkin.template_id)
        .is('archived_at', null)
        .order('position'),
    );
    return toPendingCheckin(checkin, questions);
  },

  async submit(input: SubmitCheckinInput): Promise<void> {
    await enqueueSyncWrite(input.clientId, {
      entity: 'checkin',
      op: 'submit',
      payload: {
        checkin_id: input.checkinId,
        answers: input.answers.map((answer) => ({
          question_id: answer.questionId,
          value: answer.value,
        })),
        submitted_at: input.submittedAt,
      },
    });
  },
};
