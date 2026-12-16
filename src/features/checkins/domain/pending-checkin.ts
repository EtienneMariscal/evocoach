import type { CheckinQuestion } from './question';

/**
 * El check-in que el cliente tiene por responder (T7.9): el pendiente más reciente de su vínculo activo, con las preguntas VIGENTES
 * de su cuestionario por posición. Las archivadas no llegan: no se contestan (son del historial). Sale de `get_client_snapshot`
 * o de leer las tablas bajo RLS (mismo resultado).
 */
export type PendingCheckin = {
  readonly id: string;
  /** El día (`YYYY-MM-DD`, del cliente) en que le tocaba. */
  readonly dueOn: string;
  readonly templateId: string;
  readonly questions: readonly CheckinQuestion[];
};
