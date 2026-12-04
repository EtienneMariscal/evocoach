import { FOOD_SEARCH_DEBOUNCE_MS, FOOD_SEARCH_LIMIT, normalizeFoodQuery } from './food';

/**
 * Los ejercicios de la biblioteca del profesional (T4.5). TypeScript puro.
 *
 * `seed` es el catálogo global que trae la migración 016 y `custom`, los ejercicios que crea el profesional.
 */
export type ExerciseSource = 'seed' | 'custom';

export type Exercise = {
  readonly id: string;
  readonly name: string;
  /** Grupo muscular («Pecho», «Espalda»…). `null` = sin dato. */
  readonly muscleGroup: string | null;
  /** Material («Barra», «Mancuernas»…). `null` = sin dato. */
  readonly equipment: string | null;
  readonly instructions: string | null;
  /** Enlace `https` a un vídeo externo (la app no sube vídeo). */
  readonly videoUrl: string | null;
  readonly source: ExerciseSource;
  /** Es un ejercicio propio del profesional (y no del catálogo). */
  readonly isOwn: boolean;
};

/** La RPC `search_exercises` (migración 016) admite hasta 100; con 50 se llena una pantalla con scroll. */
export const EXERCISE_SEARCH_LIMIT = FOOD_SEARCH_LIMIT;
export const EXERCISE_SEARCH_DEBOUNCE_MS = FOOD_SEARCH_DEBOUNCE_MS;

/** Mismo tratamiento que los alimentos: sin espacios de más y con el tope de la RPC (100 caracteres). */
export const normalizeExerciseQuery = normalizeFoodQuery;

/** ¿Puede haber más ejercicios que los que llegaron? Si la lista llena el tope, sí: hay que afinar el texto. */
export function mayHaveMoreExercises(exercises: readonly Exercise[]): boolean {
  return exercises.length >= EXERCISE_SEARCH_LIMIT;
}
