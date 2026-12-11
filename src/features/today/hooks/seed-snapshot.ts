import type { QueryClient } from '@tanstack/react-query';

import type { ClientSnapshot } from '@contracts/sync';

import { todayRepository } from '../data/today-repository';
import type { MealCompletion } from '../domain/meal-completions';
import { mealCompletionsKey } from './today-keys';
import { todayPlanKey } from './use-today-plan';

/** `'refresh'`: leer siempre. `'if-missing'`: solo si la caché no tiene el dato. */
export type PrefetchMode = 'refresh' | 'if-missing';

/**
 * Lo que «Hoy» recibe del prefetch del snapshot (T6.8, ADR 0002 «Actualización (T6.8)»). Lo orquesta `features/sync`; cada feature
 * conoce sus propias claves y la forma de lo que guardan, así que es ella quien siembra su caché.
 */

/**
 * Vuelve a leer la dieta vigente y la deja en la caché de «Hoy» (también cuando no hay ninguna: `null`). `'refresh'` (por defecto)
 * lee siempre, aunque lo guardado fuera reciente: se usa porque el snapshot dijo que la versión del plan cambió. `'if-missing'` solo
 * lee si la caché no tiene dato de la dieta (un volcado recortado o descartado se llevó la dieta pero no su apunte de versión). Rechaza
 * si la lectura falla (el que llama decide).
 */
export async function prefetchTodayPlan(
  queryClient: QueryClient,
  userId: string,
  mode: PrefetchMode = 'refresh',
): Promise<void> {
  if (mode === 'if-missing' && queryClient.getQueryData(todayPlanKey(userId)) !== undefined) {
    return;
  }
  await queryClient.fetchQuery({
    queryKey: todayPlanKey(userId),
    queryFn: () => todayRepository.activeDiet(userId),
    staleTime: 0,
    // Sin reintentos: el cliente es `offlineFirst` y un reintento por falta de red se QUEDARÍA en pausa hasta que vuelva, con el prefetch
    // entero colgado. Si falla, se rechaza al momento y el siguiente aviso (primer plano, red de vuelta) lo repite.
    retry: false,
  });
}

/**
 * Pone en la caché de cada día de `days` lo marcado en el snapshot (una lista vacía si ese día no tiene marcas): así, sin red y al
 * cambiar de día, «Hoy» ya tiene la lista y se puede marcar. No pisa una consulta leída desde `readAfter` (el momento en que se
 * empezó a pedir el snapshot): una lectura posterior puede traer algo más reciente que lo que lleva el snapshot. Da cuántos días
 * sembró.
 */
export function seedMealCompletions(
  queryClient: QueryClient,
  userId: string,
  snapshot: Pick<ClientSnapshot, 'meal_completions'>,
  days: readonly string[],
  readAfter: number,
): number {
  const byDay = new Map<string, MealCompletion[]>(days.map((day) => [day, []]));
  for (const row of snapshot.meal_completions) {
    byDay.get(row.local_date)?.push({ id: row.id, mealId: row.meal_id, status: row.status });
  }
  let seeded = 0;
  for (const [day, completions] of byDay) {
    const queryKey = mealCompletionsKey(userId, day);
    const state = queryClient.getQueryState(queryKey);
    if (state !== undefined && state.dataUpdatedAt >= readAfter) {
      continue;
    }
    queryClient.setQueryData<readonly MealCompletion[]>(queryKey, completions);
    seeded += 1;
  }
  return seeded;
}
