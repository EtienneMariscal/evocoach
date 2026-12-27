import { skipToken, useQuery } from '@tanstack/react-query';

import { useSessionUser } from '@/features/auth';

import { foodsRepository } from '../data/foods-repository';
import { normalizeFoodQuery } from '../domain/food';
import { libraryKeys } from './library-keys';
import { searchResult } from './search-result';

/** Cuánto vale una búsqueda ya hecha antes de repetirla: el catálogo casi no cambia, y crear o editar un alimento propio invalida su familia (`foodsKey`). */
const FOOD_SEARCH_STALE_MS = 5 * 60 * 1000;

/** La clave de una búsqueda de alimentos (por cuenta y por texto normalizado: «pollo » y «pollo» comparten caché). */
export const foodSearchKey = (userId: string, query: string) =>
  libraryKeys.scoped(userId, 'foods', 'search', normalizeFoodQuery(query));

/**
 * La búsqueda de alimentos para el texto (ya con su retraso: quien llama lo pasa por `useDebouncedValue`). Mientras llega la
 * respuesta de un texto nuevo se sigue viendo la lista del anterior (`isPlaceholderData`): la lista no parpadea vacía a cada
 * tecla. Solo la de la MISMA cuenta: lo de otra no se enseña ni un instante (ADR 0023).
 */
export function useFoodSearch(text: string) {
  const userId = useSessionUser()?.id;
  const query = normalizeFoodQuery(text);
  return searchResult(
    useQuery({
      queryKey: foodSearchKey(userId ?? '', query),
      queryFn: userId === undefined ? skipToken : () => foodsRepository.search(query),
      placeholderData: (previous, previousQuery) =>
        previousQuery?.queryKey[1] === userId ? previous : undefined,
      staleTime: FOOD_SEARCH_STALE_MS,
    }),
  );
}
