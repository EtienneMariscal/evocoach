import { userQueryKeys } from '@/core/query';

/** La familia de claves del entreno (ADR 0023): `['workouts', cuenta, recurso, ...parámetros]`. */
export const workoutKeys = userQueryKeys('workouts');

/** Un entreno con sus series (T5.4). */
export const sessionKey = (userId: string, logId: string) =>
  workoutKeys.scoped(userId, 'session', logId);

/** El entreno en curso de un día de la rutina y un día del calendario (T5.4): lo que ofrece «Continuar entreno». */
export const openSessionKey = (userId: string, planDayId: string, localDate: string) =>
  workoutKeys.scoped(userId, 'open-session', planDayId, localDate);

/** Todos los entrenos en curso de la cuenta: el prefijo con el que se relee cuál hay, sea el día que sea. */
export const allOpenSessionsKey = (userId: string) => workoutKeys.scoped(userId, 'open-session');

/** La clave de la escritura de «empezar entreno». */
export const startSessionKey = (userId: string) => workoutKeys.scoped(userId, 'start-session');

/** La clave de las escrituras de series (`isMutating` cuenta cuántas hay en curso). */
export const saveSetKey = (userId: string) => workoutKeys.scoped(userId, 'save-set');

/** Los últimos entrenos terminados de un día de la rutina (T5.5): de ahí sale la «última vez» de cada ejercicio. */
export const recentWorkoutsKey = (userId: string, planDayId: string) =>
  workoutKeys.scoped(userId, 'recent', planDayId);

/** Todos los entrenos recientes de la cuenta: el prefijo con el que se relee al terminar uno, sea de qué día sea. */
export const allRecentWorkoutsKey = (userId: string) => workoutKeys.scoped(userId, 'recent');

/** La clave de la escritura de «terminar entreno». */
export const finishSessionKey = (userId: string) => workoutKeys.scoped(userId, 'finish-session');

/** La clave de la escritura de «descartar entreno». */
export const discardSessionKey = (userId: string) => workoutKeys.scoped(userId, 'discard-session');

/** Los días de los entrenos terminados entre dos fechas (T5.9): lo que cuenta la vista semanal y la adherencia. */
export const completedDaysKey = (userId: string, from: string, to: string) =>
  workoutKeys.scoped(userId, 'completed-days', from, to);

/** Todos los rangos de días entrenados de la cuenta: el prefijo con el que se relee al terminar un entreno. */
export const allCompletedDaysKey = (userId: string) => workoutKeys.scoped(userId, 'completed-days');

/** El historial de entrenos terminados del cliente (T5.8): la lista de la sección «Entrenos» de Progreso. */
export const workoutHistoryKey = (userId: string) => workoutKeys.scoped(userId, 'history');

/**
 * El historial de entrenos de UN cliente, leído por su PROFESIONAL (T5.10): cuelga de la cuenta del profesional y del id del cliente,
 * y no del `history` de arriba (ese es del propio cliente), así una lectura ajena nunca pisa ni se mezcla con las del cliente.
 */
export const clientWorkoutHistoryKey = (proId: string, clientId: string) =>
  workoutKeys.scoped(proId, 'client', clientId, 'history');
