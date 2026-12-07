import { userQueryKeys } from '@/core/query';

/** La familia de claves de «Hoy» (ADR 0023): `['today', cuenta, recurso, ...parámetros]`. */
export const todayKeys = userQueryKeys('today');

/** Las marcas de comidas de UN día (T5.2). Cuelga de la cuenta: cambiar de cuenta no enseña lo marcado por la anterior. */
export const mealCompletionsKey = (userId: string, localDate: string) =>
  todayKeys.scoped(userId, 'meal-completions', localDate);

/** Las marcas de comidas de TODOS los días de la cuenta: el prefijo con el que se relee lo marcado, sea el día que sea. */
export const allMealCompletionsKey = (userId: string) =>
  todayKeys.scoped(userId, 'meal-completions');

/** La clave de la escritura de «marcar hecha» (`isMutating` cuenta cuántas hay en curso o en cola). */
export const setMealDoneKey = (userId: string) => todayKeys.scoped(userId, 'set-meal-done');
