import { useLocalSearchParams } from 'expo-router';

import { useTranslation } from '@/core/i18n';
import { formatLocalDay, formatLongDate } from '@/core/utils/format-date';
import { routeParam } from '@/core/utils/route-param';
import { QueryStatus } from '@/features/feedback';
import { Box, Card, Screen, StackHeader, Text } from '@/ui/primitives';

import type { CheckinDetail } from '../domain/records';
import { useCheckinRecord } from '../hooks/use-checkin-records';
import { useRefreshFailureToast } from '../hooks/use-refresh-failure-toast';
import { AnswerList } from './AnswerList';

type DetailProps = { checkin: CheckinDetail };

/** El check-in del cliente: cuándo lo envió, sus respuestas y el comentario de su profesional (o que aún no lo ha revisado). */
function SentDetail({ checkin }: DetailProps) {
  const { t } = useTranslation(['checkins']);
  const reviewed = checkin.status === 'reviewed';
  return (
    <Box gap={3} testID="checkin-sent">
      <Card>
        <Text variant="heading" accessibilityRole="header">
          {t('checkins:client.sent.heading', { date: formatLocalDay(checkin.dueOn) })}
        </Text>
        <Text tone="secondary">
          {t('checkins:client.sent.sent', { date: formatLongDate(checkin.submittedAt) })}
        </Text>
      </Card>
      <AnswerList answers={checkin.answers} density="client" />
      <Card testID="checkin-sent-feedback">
        <Text variant="heading" accessibilityRole="header">
          {t('checkins:client.sent.feedbackTitle')}
        </Text>
        {reviewed ? (
          <>
            <Text>{checkin.feedback ?? t('checkins:client.sent.noFeedback')}</Text>
            {checkin.reviewedAt === null ? null : (
              <Text tone="secondary">
                {t('checkins:client.sent.reviewedOn', { date: formatLongDate(checkin.reviewedAt) })}
              </Text>
            )}
          </>
        ) : (
          <Text tone="secondary">{t('checkins:client.sent.waiting')}</Text>
        )}
      </Card>
    </Box>
  );
}

/**
 * Un check-in que el cliente ya envió (T7.10, ADR 0067), de solo lectura: sus respuestas y lo que su profesional le comentó al
 * revisarlo. Se abre desde el historial de la pestaña «Check-in». Un check-in que ya no se ve da «ya no está disponible».
 */
export function SentCheckinScreen() {
  const { t } = useTranslation(['checkins']);
  const params = useLocalSearchParams<{ id: string }>();
  const record = useCheckinRecord(routeParam(params.id));
  useRefreshFailureToast(record);
  const checkin = record.data;

  let body;
  if (checkin === undefined) {
    body = (
      <QueryStatus
        query={record}
        loadingMessage={t('checkins:client.sent.loading')}
        retryLabel={t('checkins:client.sent.retry')}
      />
    );
  } else if (checkin === null) {
    body = (
      <Text tone="danger" accessibilityRole="alert" testID="checkin-sent-gone">
        {t('checkins:client.sent.gone')}
      </Text>
    );
  } else {
    body = <SentDetail checkin={checkin} />;
  }

  return (
    <>
      <StackHeader title={t('checkins:client.sent.title')} />
      <Screen>{body}</Screen>
    </>
  );
}
