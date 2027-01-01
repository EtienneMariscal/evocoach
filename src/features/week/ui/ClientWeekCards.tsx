import { useEffect } from 'react';

import { useTranslation } from '@/core/i18n';
import { ReadStatus, useToast } from '@/features/feedback';
import { Card } from '@/ui/primitives';

import { useClientWeek } from '../hooks/use-week';
import { ActivityCard } from './ActivityCard';
import { WeekCard } from './WeekSummaryCard';

/**
 * La semana de un cliente y su constancia, en el resumen de su ficha (ADR 0108). Las dos salen de las mismas lecturas, así que cargan y fallan juntas. Sin
 * plan vigente no hay semana, y sin nada registrado no hay constancia: que no hay actividad ya lo dice la tarjeta de cómo va.
 */
export function ClientWeekCards({ clientId }: { clientId: string }) {
  const { t } = useTranslation(['week']);
  const { showError } = useToast();
  const { state, retry, activity } = useClientWeek(clientId);

  const refreshError = state.kind === 'ready' ? state.refreshError : null;
  useEffect(() => {
    if (refreshError !== null) {
      showError(refreshError, { onRetry: retry });
    }
  }, [refreshError, showError, retry]);

  if (state.kind !== 'ready') {
    return (
      <Card density="pro" testID="client-week-status">
        <ReadStatus
          failure={state.kind === 'failed' ? state.code : null}
          onRetry={retry}
          loadingMessage={t('week:client.loading')}
          retryLabel={t('week:client.retry')}
          retryTestID="client-week-retry"
        />
      </Card>
    );
  }
  return (
    <>
      {state.hasDiet || state.hasRoutine ? <WeekCard week={state.week} density="pro" /> : null}
      {activity.trainedDays + activity.mealDays === 0 ? null : (
        <ActivityCard activity={activity} density="pro" />
      )}
    </>
  );
}
