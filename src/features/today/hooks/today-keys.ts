import type { QueryFilters } from '@tanstack/react-query';

import { userQueryKeys } from '@/core/query';

/** La familia de claves de «Hoy» (ADR 0023): `['today', cuenta, recurso, ...parámetros]`. */
export const todayKeys = userQueryKeys('today');

/** Las marcas de comidas de UN día (T5.2). Cuelga de la cuenta: cambiar de cuenta no enseña lo marcado por la anterior. */
export const mealCompletionsKey = (userId: string, localDate: string) =>
  todayKeys.scoped(userId, 'meal-completions', localDate);

/** Las marcas de comidas de TODOS los días de la cuenta: el prefijo con el que se relee lo marcado, sea el día que sea. */
export const allMealCompletionsKey = (userId: string) =>
  todayKeys.scoped(userId, 'meal-completions');

/**
 * Las marcas de comidas de un PERIODO de días (T5.9): la vista semanal y la adherencia. Cuelga del prefijo de todas las marcas, así
 * que marcar una comida (que relee `allMealCompletionsKey`) también la actualiza.
 */
export const mealMarksKey = (userId: string, from: string, to: string) =>
  todayKeys.scoped(userId, 'meal-completions', 'period', from, to);

/**
 * Las consultas de PERIODO (`mealMarksKey`) que ya tienen datos y cuyo rango incluye ese día: las que una marca de ese día cambia. Se
 * filtra por el rango de la clave (`from` y `to`, en las posiciones 4 y 5), sin tocar las que aún cargan (cancelarlas las dejaría
 * sin datos).
 */
export const mealMarksCovering = (userId: string, localDate: string): QueryFilters => ({
  queryKey: todayKeys.scoped(userId, 'meal-completions', 'period'),
  predicate: (query) => {
    const from = query.queryKey[4];
    const to = query.queryKey[5];
    return (
      query.state.data !== undefined &&
      typeof from === 'string' &&
      typeof to === 'string' &&
      from <= localDate &&
      localDate <= to
    );
  },
});

/** Lo de un cliente leído por su profesional: cuelga de la cuenta del PROFESIONAL y nunca se mezcla con lo que lee el propio cliente (ADR 0057). */
export const clientDayKey = (proId: string, clientId: string) =>
  todayKeys.scoped(proId, 'client', clientId);

/** La dieta vigente de un cliente, leída por su profesional. */
export const clientDietKey = (proId: string, clientId: string) =>
  todayKeys.scoped(proId, 'client', clientId, 'active-diet');

/** Las marcas de comidas de un cliente en un periodo, leídas por su profesional. */
export const clientMealMarksKey = (proId: string, clientId: string, from: string, to: string) =>
  todayKeys.scoped(proId, 'client', clientId, 'meal-completions', from, to);

/** La clave de la escritura de «marcar hecha» (`isMutating` cuenta cuántas hay en curso o en cola). */
export const setMealDoneKey = (userId: string) => todayKeys.scoped(userId, 'set-meal-done');
