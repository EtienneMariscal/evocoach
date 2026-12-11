import type { QueryClient } from '@tanstack/react-query';

import type { ClientSnapshot } from '@contracts/sync';

import { RECENT_WORKOUTS_LIMIT } from '../data/workout-sessions-repository';
import { routineRepository } from '../data/routine-repository';
import type { PastWorkout } from '../domain/last-time';
import { activeRoutineKey } from './use-active-routine';
import { recentWorkoutsKey } from './workout-keys';

/**
 * Lo que el entreno recibe del prefetch del snapshot (T6.8, ADR 0002 «Actualización (T6.8)»). Lo orquesta `features/sync`; cada
 * feature conoce sus propias claves y la forma de lo que guardan, así que es ella quien siembra su caché.
 */

/** `'refresh'`: leer siempre. `'if-missing'`: solo si la caché no tiene el dato. */
export type PrefetchMode = 'refresh' | 'if-missing';

/**
 * Vuelve a leer la rutina vigente (con el ejercicio del catálogo que el snapshot no lleva: grupo, material, instrucciones, vídeo) y
 * la deja en la caché del entreno (también cuando no hay ninguna: `null`). `'refresh'` (por defecto) lee siempre, aunque lo guardado
 * fuera reciente: se usa porque el snapshot dijo que la versión del plan cambió. `'if-missing'` solo lee si la caché no tiene dato de
 * la rutina (un volcado recortado o descartado se llevó la rutina pero no su apunte de versión). Rechaza si la lectura falla (el que
 * llama decide).
 */
export async function prefetchActiveRoutine(
  queryClient: QueryClient,
  userId: string,
  mode: PrefetchMode = 'refresh',
): Promise<void> {
  if (mode === 'if-missing' && queryClient.getQueryData(activeRoutineKey(userId)) !== undefined) {
    return;
  }
  await queryClient.fetchQuery({
    queryKey: activeRoutineKey(userId),
    queryFn: () => routineRepository.activeRoutine(userId),
    staleTime: 0,
    // Sin reintentos: el cliente es `offlineFirst` y un reintento por falta de red se QUEDARÍA en pausa hasta que vuelva, con el prefetch
    // entero colgado. Si falla, se rechaza al momento y el siguiente aviso (primer plano, red de vuelta) lo repite.
    retry: false,
  });
}

type SnapshotWorkout = ClientSnapshot['workouts'][number];

/** Del más reciente al más antiguo: por día y, con el mismo día, por la hora de fin (la misma que pide `recentCompleted`). */
function newestFirst(a: SnapshotWorkout, b: SnapshotWorkout): number {
  if (a.local_date !== b.local_date) {
    return a.local_date < b.local_date ? 1 : -1;
  }
  const aEnd = a.finished_at ?? '';
  const bEnd = b.finished_at ?? '';
  return aEnd === bEnd ? 0 : aEnd < bEnd ? 1 : -1;
}

/**
 * Pone en la caché de cada día de la RUTINA del snapshot sus últimos entrenos TERMINADOS (los `RECENT_WORKOUTS_LIMIT` más recientes),
 * de donde sale la «última vez» de cada ejercicio: sin red, la sesión de entreno también la enseña. Los entrenos en curso u omitidos
 * no entran (no son «la última vez»). No pisa una consulta leída desde `readAfter` (el momento en que se empezó a pedir el
 * snapshot). Da cuántos días de la rutina sembró.
 */
export function seedRecentWorkouts(
  queryClient: QueryClient,
  userId: string,
  snapshot: Pick<ClientSnapshot, 'plans' | 'workouts'>,
  readAfter: number,
): number {
  const routine = snapshot.plans.find((plan) => plan.kind === 'routine');
  if (routine === undefined) {
    return 0;
  }
  let seeded = 0;
  for (const day of routine.days) {
    const queryKey = recentWorkoutsKey(userId, day.id);
    const state = queryClient.getQueryState(queryKey);
    if (state !== undefined && state.dataUpdatedAt >= readAfter) {
      continue;
    }
    const recent: PastWorkout[] = snapshot.workouts
      .filter((workout) => workout.plan_day_id === day.id && workout.status === 'completed')
      .sort(newestFirst)
      .slice(0, RECENT_WORKOUTS_LIMIT)
      .map((workout) => ({
        id: workout.id,
        localDate: workout.local_date,
        sets: workout.sets.map((set) => ({
          routineExerciseId: set.routine_exercise_id,
          setIndex: set.set_index,
          reps: set.reps,
          weightKg: set.weight_kg,
        })),
      }));
    queryClient.setQueryData<readonly PastWorkout[]>(queryKey, recent);
    seeded += 1;
  }
  return seeded;
}
