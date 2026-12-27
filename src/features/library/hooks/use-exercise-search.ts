import { skipToken, useQuery } from '@tanstack/react-query';

import { useSessionUser } from '@/features/auth';

import { exercisesRepository } from '../data/exercises-repository';
import { normalizeExerciseQuery } from '../domain/exercise';
import { libraryKeys } from './library-keys';
import { searchResult } from './search-result';

/** Cuánto vale una búsqueda ya hecha antes de repetirla: el catálogo casi no cambia, y crear o editar un ejercicio propio invalida su familia (`exercisesKey`, ver `use-exercise`). */
const EXERCISE_SEARCH_STALE_MS = 5 * 60 * 1000;

/** La clave de una búsqueda de ejercicios (por cuenta y por texto normalizado). */
export const exerciseSearchKey = (userId: string, query: string) =>
  libraryKeys.scoped(userId, 'exercises', 'search', normalizeExerciseQuery(query));

/**
 * La búsqueda de ejercicios para el texto (ya con su retraso: quien llama lo pasa por `useDebouncedValue`). Mientras llega la
 * respuesta de un texto nuevo se sigue viendo la lista del anterior (`isPlaceholderData`), solo la de la MISMA cuenta (ADR 0023).
 */
export function useExerciseSearch(text: string) {
  const userId = useSessionUser()?.id;
  const query = normalizeExerciseQuery(text);
  return searchResult(
    useQuery({
      queryKey: exerciseSearchKey(userId ?? '', query),
      queryFn: userId === undefined ? skipToken : () => exercisesRepository.search(query),
      placeholderData: (previous, previousQuery) =>
        previousQuery?.queryKey[1] === userId ? previous : undefined,
      staleTime: EXERCISE_SEARCH_STALE_MS,
    }),
  );
}
