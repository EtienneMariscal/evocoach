/** Los tipos de pregunta de un check-in: los de `question_type` (migración 001). */
export const QUESTION_TYPES = [
  'scale',
  'number',
  'yes_no',
  'single_choice',
  'multi_choice',
  'text',
] as const;
export type QuestionType = (typeof QUESTION_TYPES)[number];

/**
 * La configuración de una pregunta tal como la guarda la base (`checkin_questions.config`, migración 009): cada tipo admite solo
 * sus claves y la base las valida (`is_valid_question_config`).
 *   scale, yes_no                {} (la escala es siempre de 1 a 10)
 *   number                       min, max, step (para la pantalla) y unit
 *   single_choice, multi_choice  options
 *   text                         max_length
 */
export type QuestionConfig = {
  readonly min?: number;
  readonly max?: number;
  readonly step?: number;
  readonly unit?: string;
  readonly options?: readonly string[];
  readonly max_length?: number;
};

/** Una pregunta VIGENTE de una plantilla de check-in. Las archivadas no llegan a la app (son del historial del cliente). */
export type CheckinQuestion = {
  readonly id: string;
  readonly templateId: string;
  readonly position: number;
  readonly type: QuestionType;
  readonly label: string;
  readonly help: string | null;
  readonly required: boolean;
  readonly config: QuestionConfig;
};

/** Lo que se guarda al añadir o sustituir una pregunta: todo menos lo que pone la base (id, plantilla, posición). */
export type QuestionInput = {
  readonly type: QuestionType;
  readonly label: string;
  readonly help: string | null;
  readonly required: boolean;
  readonly config: QuestionConfig;
};

/** Una plantilla de check-in del profesional (un cuestionario), sin sus preguntas. */
export type CheckinTemplateSummary = {
  readonly id: string;
  readonly name: string;
  /** Cuántas preguntas vigentes tiene. */
  readonly questionCount: number;
  readonly createdAt: string;
};

/** Una plantilla con sus preguntas vigentes, por posición. */
export type CheckinTemplate = {
  readonly id: string;
  readonly name: string;
  readonly questions: readonly CheckinQuestion[];
};

/** Tope de plantillas que trae la lista; sin paginar (el tope por profesional llega con T10.5). */
export const CHECKIN_TEMPLATE_LIST_LIMIT = 200;

/** Las preguntas por posición; con la misma posición (no hay restricción única), por id para que el orden no dependa de la lectura. */
export function sortQuestions(questions: readonly CheckinQuestion[]): readonly CheckinQuestion[] {
  return [...questions].sort(
    (a, b) => a.position - b.position || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
}

/** Las plantillas por nombre (sin distinguir tildes ni mayúsculas) y, con el mismo nombre, la más reciente primero. */
export function sortTemplates(
  templates: readonly CheckinTemplateSummary[],
): readonly CheckinTemplateSummary[] {
  return [...templates].sort(
    (a, b) =>
      a.name.localeCompare(b.name, 'es', { sensitivity: 'base' }) ||
      b.createdAt.localeCompare(a.createdAt),
  );
}

export type MoveDirection = 'up' | 'down';

/**
 * El orden nuevo de una lista de ids al mover uno una posición: intercambia con el vecino de arriba o de abajo. `null` si no hay a
 * dónde moverlo (ya es el primero o el último) o si el id no está. Devuelve una lista nueva: es lo que se manda a
 * `reorder_checkin_questions`, que recibe la lista COMPLETA de preguntas vigentes en el orden pedido.
 */
export function moveQuestionId(
  ids: readonly string[],
  id: string,
  direction: MoveDirection,
): readonly string[] | null {
  const from = ids.indexOf(id);
  const to = direction === 'up' ? from - 1 : from + 1;
  if (from === -1 || to < 0 || to >= ids.length) {
    return null;
  }
  const moved = [...ids];
  moved[from] = ids[to] as string;
  moved[to] = id;
  return moved;
}
