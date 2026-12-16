import { z } from 'zod';

import { AppError } from '@/core/errors';
import { getSupabase } from '@/core/supabase';
import { execute } from '@/core/supabase/execute';
import type { Json } from '@/core/supabase/database.types';

import {
  CHECKIN_TEMPLATE_LIST_LIMIT,
  type CheckinTemplate,
  type CheckinTemplateSummary,
  type QuestionConfig,
  type QuestionInput,
} from '../domain/question';
import { QUESTION_COLUMNS, questionRow, toQuestion } from './question-row';

const templateListRow = z.object({
  id: z.string(),
  name: z.string(),
  created_at: z.string(),
  // `checkin_questions(count)` con el filtro de vigentes: una sola fila con el recuento.
  checkin_questions: z.array(z.object({ count: z.number() })),
});

const templateReadRow = z.object({
  id: z.string(),
  name: z.string(),
  checkin_questions: z.array(questionRow),
});

const idRow = z.object({ id: z.string() });
const positionRow = z.object({ position: z.number() });

/** La configuración como JSON de la base: sin `readonly` (el tipo `Json` no los admite) y solo con las claves que hay. */
function configToJson(config: QuestionConfig): { [key: string]: Json | undefined } {
  return {
    ...(config.min === undefined ? {} : { min: config.min }),
    ...(config.max === undefined ? {} : { max: config.max }),
    ...(config.step === undefined ? {} : { step: config.step }),
    ...(config.unit === undefined ? {} : { unit: config.unit }),
    ...(config.options === undefined ? {} : { options: [...config.options] }),
    ...(config.max_length === undefined ? {} : { max_length: config.max_length }),
  };
}

function parseId(data: unknown): string {
  const id = z.string().min(1).safeParse(data);
  if (!id.success) {
    throw new AppError('unknown');
  }
  return id.data;
}

/** Una escritura con `.select('id')` que no tocó ninguna fila: lo que se iba a cambiar ya no está (o ya estaba archivado). */
function requireRow(rows: unknown): void {
  if (!Array.isArray(rows) || rows.length === 0) {
    throw new AppError('not_found');
  }
}

/**
 * Los cuestionarios de check-in del profesional con sesión (T7.6, ADR 0063). Consultas bajo RLS: solo ve y escribe sus plantillas
 * (migración 009). Todo lanza `AppError` (nunca el mensaje del servidor). Las plantillas y las preguntas se ARCHIVAN, no se borran:
 * la app solo pide las vigentes, y lo archivado queda para el historial del cliente (sus respuestas son de esas preguntas).
 *   - `list()`: las plantillas vigentes con cuántas preguntas vigentes tienen. Quien lo enseña las ordena.
 *   - `read(id)`: una plantilla vigente con sus preguntas vigentes, o `null` si ya no está o no es suya.
 *   - `create(ownerId, name)`: una plantilla vacía; devuelve su id.
 *   - `rename(id, name)` y `archive(id)`: sobre una plantilla vigente (`not_found` si ya no lo es). La fecha de archivado es la del
 *     dispositivo: solo importa que no sea nula.
 *   - `addQuestion(templateId, input)`: una pregunta nueva AL FINAL (la mayor posición de la plantilla, archivadas incluidas, más 1;
 *     dos dispositivos a la vez pueden repetir posición, que no es única, y se ordenan por id). Devuelve su id.
 *   - `replaceQuestion(questionId, input)`: editar = archivar la vigente y crear otra en su posición, en una sola transacción (RPC
 *     `replace_checkin_question`, migración 024). Devuelve el id de la nueva. `conflict` si ya la editaron o quitaron.
 *   - `archiveQuestion(questionId)`: quitar una pregunta del cuestionario (sigue en el historial).
 *   - `reorderQuestions(templateId, ids)`: la lista COMPLETA de preguntas vigentes en el orden nuevo (RPC
 *     `reorder_checkin_questions`); `conflict` si ya no es la de la plantilla.
 */
export const checkinsRepository = {
  async list(): Promise<readonly CheckinTemplateSummary[]> {
    const data = await execute(() =>
      getSupabase()
        .from('checkin_templates')
        .select('id, name, created_at, checkin_questions(count)')
        .is('archived_at', null)
        .is('checkin_questions.archived_at', null)
        .limit(CHECKIN_TEMPLATE_LIST_LIMIT),
    );
    const rows = z.array(templateListRow).safeParse(data);
    if (!rows.success) {
      throw new AppError('unknown');
    }
    return rows.data.map((row) => ({
      id: row.id,
      name: row.name,
      questionCount: row.checkin_questions[0]?.count ?? 0,
      createdAt: row.created_at,
    }));
  },

  async read(templateId: string): Promise<CheckinTemplate | null> {
    const data = await execute(() =>
      getSupabase()
        .from('checkin_templates')
        .select(`id, name, checkin_questions(${QUESTION_COLUMNS})`)
        .eq('id', templateId)
        .is('archived_at', null)
        .is('checkin_questions.archived_at', null)
        .maybeSingle(),
    );
    if (data === null) {
      return null;
    }
    const row = templateReadRow.safeParse(data);
    if (!row.success) {
      throw new AppError('unknown');
    }
    return {
      id: row.data.id,
      name: row.data.name,
      questions: row.data.checkin_questions.map(toQuestion),
    };
  },

  async create(ownerId: string, name: string): Promise<string> {
    const data = await execute(() =>
      getSupabase()
        .from('checkin_templates')
        .insert({ professional_id: ownerId, name })
        .select('id')
        .single(),
    );
    const row = idRow.safeParse(data);
    if (!row.success) {
      throw new AppError('unknown');
    }
    return row.data.id;
  },

  async rename(templateId: string, name: string): Promise<void> {
    requireRow(
      await execute(() =>
        getSupabase()
          .from('checkin_templates')
          .update({ name })
          .eq('id', templateId)
          .is('archived_at', null)
          .select('id'),
      ),
    );
  },

  async archive(templateId: string): Promise<void> {
    requireRow(
      await execute(() =>
        getSupabase()
          .from('checkin_templates')
          // `is_default` se apaga a la vez: una plantilla archivada no puede ser la de por defecto (`default_not_archived`).
          .update({ archived_at: new Date().toISOString(), is_default: false })
          .eq('id', templateId)
          .is('archived_at', null)
          .select('id'),
      ),
    );
  },

  async addQuestion(templateId: string, input: QuestionInput): Promise<string> {
    const last = await execute(() =>
      getSupabase()
        .from('checkin_questions')
        .select('position')
        .eq('template_id', templateId)
        .order('position', { ascending: false })
        .limit(1),
    );
    const positions = z.array(positionRow).safeParse(last);
    if (!positions.success) {
      throw new AppError('unknown');
    }
    const position = positions.data[0] === undefined ? 0 : positions.data[0].position + 1;
    const data = await execute(() =>
      getSupabase()
        .from('checkin_questions')
        .insert({
          template_id: templateId,
          position,
          type: input.type,
          label: input.label,
          help: input.help,
          required: input.required,
          config: configToJson(input.config),
        })
        .select('id')
        .single(),
    );
    const row = idRow.safeParse(data);
    if (!row.success) {
      throw new AppError('unknown');
    }
    return row.data.id;
  },

  async replaceQuestion(questionId: string, input: QuestionInput): Promise<string> {
    return parseId(
      await execute(() =>
        getSupabase().rpc('replace_checkin_question', {
          p_question_id: questionId,
          p_type: input.type,
          p_label: input.label,
          // @ts-expect-error el tipo generado no admite nulo en `p_help`, pero la RPC lo acepta (sin ayuda = null)
          p_help: input.help,
          p_required: input.required,
          p_config: configToJson(input.config),
        }),
      ),
    );
  },

  async archiveQuestion(questionId: string): Promise<void> {
    requireRow(
      await execute(() =>
        getSupabase()
          .from('checkin_questions')
          .update({ archived_at: new Date().toISOString() })
          .eq('id', questionId)
          .is('archived_at', null)
          .select('id'),
      ),
    );
  },

  async reorderQuestions(templateId: string, questionIds: readonly string[]): Promise<void> {
    await execute(() =>
      getSupabase().rpc('reorder_checkin_questions', {
        p_template_id: templateId,
        p_question_ids: [...questionIds],
      }),
    );
  },
};
