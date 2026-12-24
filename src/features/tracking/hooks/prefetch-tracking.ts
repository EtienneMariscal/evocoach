import type { QueryClient } from '@tanstack/react-query';

import { prefetchIfMissing } from '@/core/query';

import { bodyMeasurementsRepository } from '../data/body-measurements-repository';
import { MEASUREMENT_TYPES } from '../domain/measurements';
import { measurementHistoryKey, weightHistoryKey } from './tracking-keys';

/** Deja el peso y las medidas en la caché si nunca se han leído: así «Progreso» se abre sin red aunque sea la primera vez. */
export async function prefetchTracking(queryClient: QueryClient, userId: string): Promise<void> {
  await Promise.all([
    prefetchIfMissing(queryClient, weightHistoryKey(userId), () =>
      bodyMeasurementsRepository.weightHistory(userId),
    ),
    ...MEASUREMENT_TYPES.map((type) =>
      prefetchIfMissing(queryClient, measurementHistoryKey(userId, type), () =>
        bodyMeasurementsRepository.measurementHistory(userId, type),
      ),
    ),
  ]);
}
