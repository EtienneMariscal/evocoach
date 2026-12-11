import { z } from 'zod';

import { localDateSchema } from './common.ts';

/**
 * Contratos de las RPC de sincronización (T6.5, migración 022, ADR 0002): lo que la outbox del cliente MANDA (un esquema por RPC, con
 * las mismas claves que sus argumentos sin el prefijo `p_`) y lo que `get_client_snapshot` DEVUELVE. Un mismo esquema valida el
 * `payload` que se guarda en la cola, lo que se envía y lo que se lee del servidor (Zod en todos los bordes).
 *
 * Reglas (ADR 0007): este directorio solo importa `zod` y otros ficheros de `shared/contracts`; los imports relativos llevan `.ts`.
 *
 * Los límites repiten los de la base (`008` y `009`) para fallar pronto en el dispositivo; la base manda: si un límite cambia allí,
 * cambia aquí. Los objetos NO son estrictos: una clave nueva del servidor no rompe a una app que aún no la conoce.
 */

const uuidSchema = z.uuid();
/** Un instante en ISO 8601 con zona (lo que da Postgres para `timestamptz`: `2026-12-09T10:11:12.123456+00:00`). */
const instantSchema = z.iso.datetime({ offset: true });
const positionSchema = z.number().int().min(0);

export const COMPLETION_STATUSES = ['done', 'skipped'] as const;
export const WORKOUT_STATUSES = ['in_progress', 'completed', 'skipped'] as const;
export const MEASURE_TYPES = [
  'weight',
  'waist',
  'hip',
  'chest',
  'arm',
  'thigh',
  'body_fat_pct',
] as const;
export const MEAL_TYPES = [
  'breakfast',
  'mid_morning',
  'lunch',
  'snack',
  'dinner',
  'other',
] as const;
export const QUESTION_TYPES = [
  'scale',
  'number',
  'yes_no',
  'single_choice',
  'multi_choice',
  'text',
] as const;

/** Cuántas series admite un lote de `upsert_set_logs`, y cuántas respuestas, `submit_checkin`. */
export const MAX_SET_LOG_BATCH = 200;
export const MAX_CHECKIN_ANSWERS = 100;
/** Cuántos días como mucho (los dos extremos incluidos: 63) puede abarcar la ventana de `get_client_snapshot`. */
export const MAX_SNAPSHOT_SPAN_DAYS = 62;

// ---------------------------------------------------------------------------------------------
// Lo que manda la cola. Siempre el estado COMPLETO de la fila (no un parche) y el `id` es la clave de idempotencia.
// ---------------------------------------------------------------------------------------------

export const upsertMealCompletionSchema = z.object({
  id: uuidSchema,
  meal_id: uuidSchema,
  local_date: localDateSchema,
  status: z.enum(COMPLETION_STATUSES),
  client_updated_at: instantSchema,
});

export const deleteMealCompletionSchema = z.object({
  meal_id: uuidSchema,
  local_date: localDateSchema,
  client_updated_at: instantSchema,
});

export const upsertWorkoutLogSchema = z.object({
  id: uuidSchema,
  plan_day_id: uuidSchema,
  local_date: localDateSchema,
  status: z.enum(WORKOUT_STATUSES),
  /** Nulo solo en un entreno omitido. */
  started_at: instantSchema.nullable(),
  /** Nulo mientras está en curso y en uno omitido. */
  finished_at: instantSchema.nullable(),
  client_updated_at: instantSchema,
  notes: z.string().max(500).nullish(),
});

/**
 * Descartar un entreno EN CURSO (T6.6c). A diferencia del resto NO es una RPC: no hay `delete_workout_log` en la migración 022, y el
 * borrado es un `DELETE` directo de `workout_logs` bajo RLS (en cascada se van sus series), como ya lo hacía la app. Va por la cola
 * para que salga DESPUÉS de lo que ese entreno tenga pendiente (su alta y sus series), sin tener que sacar nada de ella.
 */
export const deleteWorkoutLogSchema = z.object({
  id: uuidSchema,
  client_updated_at: instantSchema,
});

/** Una serie de un lote. El plan y el nombre del ejercicio los copia la base. */
export const setLogSchema = z.object({
  id: uuidSchema,
  workout_log_id: uuidSchema,
  routine_exercise_id: uuidSchema,
  set_index: z.number().int().min(1).max(50),
  reps: z.number().int().min(0).max(500),
  /** Nulo = sin carga (peso corporal). */
  weight_kg: z.number().min(0).max(1000).nullable(),
  rpe: z.number().min(1).max(10).nullable(),
  client_updated_at: instantSchema,
});

export const upsertSetLogsSchema = z.array(setLogSchema).min(1).max(MAX_SET_LOG_BATCH);

export const deleteSetLogSchema = z.object({
  workout_log_id: uuidSchema,
  routine_exercise_id: uuidSchema,
  set_index: z.number().int().min(1).max(50),
  client_updated_at: instantSchema,
});

export const upsertMeasurementSchema = z.object({
  id: uuidSchema,
  type: z.enum(MEASURE_TYPES),
  local_date: localDateSchema,
  /** En la unidad del tipo (kg, cm o %); el rango por tipo lo exige la base. */
  value: z.number(),
  client_updated_at: instantSchema,
  note: z.string().max(200).nullish(),
});

/**
 * El valor de una respuesta de un check-in según el tipo de la pregunta: un número (escala y número), un booleano (sí/no), un texto
 * (opción única y texto) o una lista de textos (opción múltiple). Una pregunta sin responder no va.
 */
export const checkinAnswerSchema = z.object({
  question_id: uuidSchema,
  value: z.union([z.number(), z.boolean(), z.string(), z.array(z.string())]),
});

export const submitCheckinSchema = z.object({
  checkin_id: uuidSchema,
  answers: z.array(checkinAnswerSchema).max(MAX_CHECKIN_ANSWERS),
  /** Cuándo lo envió el dispositivo (sin conexión, mucho antes de sincronizar); sin él, el servidor usa «ahora». */
  submitted_at: instantSchema.optional(),
});

/** La ventana de días del dispositivo de `get_client_snapshot` (la app pide hoy ± 7). */
export const clientSnapshotRangeSchema = z
  .object({ from: localDateSchema, to: localDateSchema })
  .refine(({ from, to }) => from <= to, { message: 'from_after_to' })
  .refine(
    ({ from, to }) => (Date.parse(to) - Date.parse(from)) / 86_400_000 <= MAX_SNAPSHOT_SPAN_DAYS,
    { message: 'span_too_long' },
  );

// ---------------------------------------------------------------------------------------------
// Lo que devuelve `get_client_snapshot` (JSON con claves fijas y listas vacías en vez de nulas).
// ---------------------------------------------------------------------------------------------

const dietItemSchema = z.object({
  id: uuidSchema,
  position: positionSchema,
  /** Copia del alimento y de sus macros para esa cantidad: el cliente no lee el catálogo. */
  food_name: z.string(),
  quantity_g: z.number(),
  kcal: z.number(),
  protein_g: z.number(),
  carbs_g: z.number(),
  fat_g: z.number(),
  fiber_g: z.number().nullable(),
  notes: z.string().nullable(),
});

const dietMealSchema = z.object({
  id: uuidSchema,
  position: positionSchema,
  meal_type: z.enum(MEAL_TYPES),
  label: z.string().nullable(),
  time_hint: z.string().nullable(),
  notes: z.string().nullable(),
  items: z.array(dietItemSchema),
});

const routineExerciseSchema = z.object({
  id: uuidSchema,
  position: positionSchema,
  /** Copia del nombre del ejercicio: el cliente no lee el catálogo. */
  exercise_name: z.string(),
  sets: z.number().int(),
  reps_min: z.number().int(),
  reps_max: z.number().int(),
  rest_seconds: z.number().int().nullable(),
  target_rpe: z.number().nullable(),
  notes: z.string().nullable(),
});

const planDaySchema = z.object({
  id: uuidSchema,
  position: positionSchema,
  name: z.string().nullable(),
  /** 1 = lunes … 7 = domingo; nulo = sin día fijo. */
  weekdays: z.array(z.number().int().min(1).max(7)).nullable(),
  /** Un día de dieta trae comidas y uno de rutina, ejercicios; la otra lista sale vacía. */
  meals: z.array(dietMealSchema),
  exercises: z.array(routineExerciseSchema),
});

const snapshotPlanSchema = z.object({
  id: uuidSchema,
  kind: z.enum(['diet', 'routine']),
  name: z.string(),
  description: z.string().nullable(),
  status: z.literal('active'),
  starts_on: localDateSchema.nullable(),
  ends_on: localDateSchema.nullable(),
  /** Sube al publicar: invalida lo guardado del plan. */
  version: z.number().int().min(1),
  published_at: instantSchema,
  kcal_target: z.number().nullable(),
  protein_target_g: z.number().nullable(),
  carbs_target_g: z.number().nullable(),
  fat_target_g: z.number().nullable(),
  days: z.array(planDaySchema),
});

const snapshotMealCompletionSchema = z.object({
  id: uuidSchema,
  plan_id: uuidSchema,
  meal_id: uuidSchema,
  local_date: localDateSchema,
  status: z.enum(COMPLETION_STATUSES),
  client_updated_at: instantSchema,
});

const snapshotSetSchema = z.object({
  id: uuidSchema,
  routine_exercise_id: uuidSchema,
  exercise_name: z.string(),
  set_index: z.number().int(),
  reps: z.number().int(),
  weight_kg: z.number().nullable(),
  rpe: z.number().nullable(),
  client_updated_at: instantSchema,
});

const snapshotWorkoutSchema = z.object({
  id: uuidSchema,
  plan_id: uuidSchema,
  plan_day_id: uuidSchema,
  local_date: localDateSchema,
  status: z.enum(WORKOUT_STATUSES),
  started_at: instantSchema.nullable(),
  finished_at: instantSchema.nullable(),
  notes: z.string().nullable(),
  client_updated_at: instantSchema,
  sets: z.array(snapshotSetSchema),
});

const snapshotMeasurementSchema = z.object({
  id: uuidSchema,
  type: z.enum(MEASURE_TYPES),
  local_date: localDateSchema,
  value: z.number(),
  note: z.string().nullable(),
  client_updated_at: instantSchema,
});

const snapshotQuestionSchema = z.object({
  id: uuidSchema,
  position: positionSchema,
  type: z.enum(QUESTION_TYPES),
  label: z.string(),
  help: z.string().nullable(),
  required: z.boolean(),
  /** Según el tipo: `min`/`max`/`step`/`unit`, `options` o `max_length`. */
  config: z.record(z.string(), z.unknown()),
});

const snapshotCheckinSchema = z.object({
  id: uuidSchema,
  due_on: localDateSchema,
  status: z.literal('pending'),
  template_id: uuidSchema,
  questions: z.array(snapshotQuestionSchema),
});

export const clientSnapshotSchema = z.object({
  generated_at: instantSchema,
  from: localDateSchema,
  to: localDateSchema,
  /** La dieta y la rutina ACTIVAS: ninguna, una o las dos. */
  plans: z.array(snapshotPlanSchema).max(2),
  meal_completions: z.array(snapshotMealCompletionSchema),
  /** Los de la ventana más los últimos terminados de cada día de la rutina (la «última vez»). */
  workouts: z.array(snapshotWorkoutSchema),
  measurements: z.array(snapshotMeasurementSchema),
  /** El pendiente más reciente, o `null`. */
  checkin: snapshotCheckinSchema.nullable(),
});

export type UpsertMealCompletion = z.infer<typeof upsertMealCompletionSchema>;
export type DeleteMealCompletion = z.infer<typeof deleteMealCompletionSchema>;
export type UpsertWorkoutLog = z.infer<typeof upsertWorkoutLogSchema>;
export type DeleteWorkoutLog = z.infer<typeof deleteWorkoutLogSchema>;
export type SetLog = z.infer<typeof setLogSchema>;
export type DeleteSetLog = z.infer<typeof deleteSetLogSchema>;
export type UpsertMeasurement = z.infer<typeof upsertMeasurementSchema>;
export type CheckinAnswer = z.infer<typeof checkinAnswerSchema>;
export type SubmitCheckin = z.infer<typeof submitCheckinSchema>;
export type ClientSnapshot = z.infer<typeof clientSnapshotSchema>;
