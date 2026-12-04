import { userQueryKeys } from '@/core/query';

/** Las claves de consulta de la biblioteca (ADR 0023: la feature primero, la cuenta después). */
export const libraryKeys = userQueryKeys('library');

/**
 * Todo lo de alimentos de una cuenta (búsquedas y fichas): lo que hay que invalidar tras crear o editar uno, porque cualquier
 * búsqueda guardada puede traerlo o dejar de traerlo.
 */
export const foodsKey = (userId: string) => libraryKeys.scoped(userId, 'foods');

/** La clave de la ficha de un alimento. */
export const foodKey = (userId: string, id: string) =>
  libraryKeys.scoped(userId, 'foods', 'detail', id);

/** Todo lo de ejercicios de una cuenta (búsquedas y fichas): lo que hay que invalidar tras crear o editar uno. */
export const exercisesKey = (userId: string) => libraryKeys.scoped(userId, 'exercises');

/** La clave de la ficha de un ejercicio. */
export const exerciseKey = (userId: string, id: string) =>
  libraryKeys.scoped(userId, 'exercises', 'detail', id);
