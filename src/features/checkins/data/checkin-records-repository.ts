import { z } from 'zod';

import { AppError } from '@/core/errors';
import { getSupabase } from '@/core/supabase';
import { execute } from '@/core/supabase/execute';

import {
  INBOX_LIMIT,
  RECORDS_LIMIT,
  RECORD_STATUSES,
  sortAnswers,
  sortInbox,
  sortRecords,
  type CheckinDetail,
  type CheckinRecord,
  type InboxItem,
} from '../domain/records';
import {
  DETAIL_COLUMNS,
  INBOX_COLUMNS,
  RECORD_COLUMNS,
  detailRow,
  inboxRow,
  questionInfoRow,
  recordRow,
  toInboxItem,
  toReceivedAnswer,
  toRecord,
} from './checkin-record-row';

const reviewedRow = z.object({ status: z.literal('reviewed') });

/**
 * Los check-ins ENVIADOS que se leen (T7.10, ADR 0067): los que recibe el profesional y el historial del cliente. Son consultas
 * directas bajo RLS (migración 009): el profesional solo lee los dirigidos a él de clientes con vínculo activo, y el cliente, los
 * suyos (aunque el vínculo haya terminado). Revisar es la RPC `review_checkin` (migración 027). Todo lanza `AppError` (nunca el
 * mensaje del servidor).
 *   - `inbox()`: los enviados SIN revisar, con el nombre del cliente, los que más llevan esperando primero.
 *   - `forClient(clientId)`: los enviados y revisados de un cliente, el día más reciente primero. Lo usa el profesional con el id de
 *     su cliente y el cliente con el suyo (su historial, con el comentario de su profesional): la RLS decide qué se ve.
 *   - `read(checkinId)`: uno con todas sus respuestas, en el orden del cuestionario, o `null` si no existe o no se ve (la RLS no
 *     distingue los casos) o aún está pendiente.
 *   - `review(checkinId, feedback)`: pasa un check-in enviado a revisado con el comentario (`null`: sin comentario). `conflict` si ya
 *     no está enviado (se revisó desde otro sitio o aún está pendiente), `not_linked` si el vínculo terminó.
 */
export const checkinRecordsRepository = {
  async inbox(): Promise<readonly InboxItem[]> {
    const rows = z
      .array(inboxRow)
      .safeParse(
        await execute(() =>
          getSupabase()
            .from('checkins')
            .select(INBOX_COLUMNS)
            .eq('status', 'submitted')
            .order('submitted_at', { ascending: true })
            .limit(INBOX_LIMIT),
        ),
      );
    if (!rows.success) {
      throw new AppError('unknown');
    }
    return sortInbox(rows.data.map(toInboxItem));
  },

  async forClient(clientId: string): Promise<readonly CheckinRecord[]> {
    const rows = z.array(recordRow).safeParse(
      await execute(() =>
        getSupabase()
          .from('checkins')
          .select(RECORD_COLUMNS)
          .eq('client_id', clientId)
          .in('status', [...RECORD_STATUSES])
          .order('due_on', { ascending: false })
          .limit(RECORDS_LIMIT),
      ),
    );
    if (!rows.success) {
      throw new AppError('unknown');
    }
    return sortRecords(rows.data.map(toRecord));
  },

  async read(checkinId: string): Promise<CheckinDetail | null> {
    const data = await execute(() =>
      getSupabase()
        .from('checkins')
        .select(DETAIL_COLUMNS)
        .eq('id', checkinId)
        .in('status', [...RECORD_STATUSES])
        .maybeSingle(),
    );
    if (data === null) {
      return null;
    }
    const row = detailRow.safeParse(data);
    if (!row.success) {
      throw new AppError('unknown');
    }
    // La posición y la unidad de cada pregunta (también las archivadas, que son de las que ya se contestaron): editar una pregunta crea
    // otra, así que la unidad es la que tenía cuando se contestó.
    const questions = z
      .array(questionInfoRow)
      .safeParse(
        await execute(() =>
          getSupabase()
            .from('checkin_questions')
            .select('id, position, config')
            .eq('template_id', row.data.template_id),
        ),
      );
    if (!questions.success) {
      throw new AppError('unknown');
    }
    const units = new Map(questions.data.map(({ id, config }) => [id, config.unit]));
    return {
      ...toInboxItem(row.data),
      answers: sortAnswers(
        row.data.checkin_answers.map((answer) =>
          toReceivedAnswer(answer, units.get(answer.question_id)),
        ),
        new Map(questions.data.map((question) => [question.id, question.position])),
      ),
    };
  },

  async review(checkinId: string, feedback: string | null): Promise<void> {
    const data = await execute(() =>
      getSupabase().rpc('review_checkin', {
        p_checkin_id: checkinId,
        ...(feedback === null ? {} : { p_feedback: feedback }),
      }),
    );
    if (!reviewedRow.safeParse(data).success) {
      throw new AppError('unknown');
    }
  },
};
