import type { UseQueryResult } from '@tanstack/react-query';

import { useTranslation } from '@/core/i18n';
import { QueryStatus } from '@/features/feedback';

type Props = {
  /** La consulta (la rutina, un entreno…), que aún NO tiene datos (el llamador ya miró `data === undefined`). */
  query: UseQueryResult;
  /** El texto de «cargando» si no es el de un entreno (p. ej. el del historial). */
  loadingMessage?: string;
};

/** `QueryStatus` con los textos de los entrenos: mientras no hay datos, «cargando» o el fallo; nunca un «sin rutina» antes de saberlo. */
export function RoutineStatus({ query, loadingMessage }: Props) {
  const { t } = useTranslation(['workouts']);
  return (
    <QueryStatus
      query={query}
      loadingMessage={loadingMessage ?? t('workouts:loading')}
      retryLabel={t('workouts:retry')}
    />
  );
}
