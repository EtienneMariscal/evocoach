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
