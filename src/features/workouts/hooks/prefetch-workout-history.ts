import type { QueryClient } from '@tanstack/react-query';

import { prefetchIfMissing } from '@/core/query';

import { workoutSessionsRepository } from '../data/workout-sessions-repository';
import { workoutHistoryKey } from './workout-keys';

/** Deja el historial de entrenos en la caché si nunca se ha leído: así «Progreso» se abre sin red aunque sea la primera vez. */
export function prefetchWorkoutHistory(queryClient: QueryClient, userId: string): Promise<void> {
  return prefetchIfMissing(queryClient, workoutHistoryKey(userId), () =>
    workoutSessionsRepository.history(userId),
  );
}
