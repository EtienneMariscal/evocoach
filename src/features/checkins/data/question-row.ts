import { z } from 'zod';

import { QUESTION_TYPES, type CheckinQuestion, type QuestionConfig } from '../domain/question';

/** Las columnas de una pregunta que lee la app. Sin `archived_at`: el repositorio pide solo las vigentes. */
export const QUESTION_COLUMNS = 'id, template_id, position, type, label, help, required, config';

/**
 * La configuración tal como la guarda la base (`is_valid_question_config`, migración 009). Las claves de más se descartan: la base
 * ya las rechaza al guardar, y lo que no se conoce no se enseña.
 */
const configRow = z.object({
  min: z.number().optional(),
  max: z.number().optional(),
  step: z.number().optional(),
  unit: z.string().optional(),
  options: z.array(z.string()).optional(),
  max_length: z.number().optional(),
});

export const questionRow = z.object({
  id: z.string(),
  template_id: z.string(),
  position: z.number(),
  type: z.enum(QUESTION_TYPES),
  label: z.string(),
  help: z.string().nullable(),
  required: z.boolean(),
  config: configRow,
});

/** Una configuración sin las claves que no están (con `exactOptionalPropertyTypes`, `undefined` no es «sin clave»). */
function toConfig(row: z.infer<typeof configRow>): QuestionConfig {
  return {
    ...(row.min === undefined ? {} : { min: row.min }),
    ...(row.max === undefined ? {} : { max: row.max }),
    ...(row.step === undefined ? {} : { step: row.step }),
    ...(row.unit === undefined ? {} : { unit: row.unit }),
    ...(row.options === undefined ? {} : { options: row.options }),
    ...(row.max_length === undefined ? {} : { max_length: row.max_length }),
  };
}

export const toQuestion = (row: z.infer<typeof questionRow>): CheckinQuestion => ({
  id: row.id,
  templateId: row.template_id,
  position: row.position,
  type: row.type,
  label: row.label,
  help: row.help,
  required: row.required,
  config: toConfig(row.config),
});
