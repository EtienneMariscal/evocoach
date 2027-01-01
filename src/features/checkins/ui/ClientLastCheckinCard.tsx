import { useRouter } from 'expo-router';

import { useTranslation } from '@/core/i18n';
import { formatLocalDay } from '@/core/utils/format-date';
import { useLogClientAccess } from '@/features/access';
import { QueryStatus, useRefreshErrorToast } from '@/features/feedback';
import { Box, Button, Card, Column, Text } from '@/ui/primitives';

import { checkinGlance } from '../domain/records';
import {
  useCheckinRecord,
  useClientCheckins,
  useRefreshClientCheckinsOnFocus,
} from '../hooks/use-checkin-records';
import { useAnswerText } from './use-answer-text';

/** Cuántas líneas del texto que escribió el cliente se ven aquí: entero está en sus respuestas. */
const QUOTE_LINES = 3;

/** Las respuestas que resumen el check-in. Verlas es abrir ese check-in: queda anotado a la vista del cliente (ADR 0092). */
function Glance({ checkinId }: { checkinId: string }) {
  const { t } = useTranslation(['checkins']);
  const answerText = useAnswerText();
  const query = useCheckinRecord(checkinId);
  useRefreshErrorToast(query);
  const checkin = query.data;
  useLogClientAccess(
    checkin ? { action: 'view_checkin', clientId: checkin.clientId, checkinId: checkin.id } : null,
  );
  if (checkin === undefined) {
    return (
      <QueryStatus
        query={query}
        loadingMessage={t('checkins:review.client.last.loading')}
        retryLabel={t('checkins:review.client.retry')}
        retryTestID="client-last-checkin-retry"
      />
    );
  }
  if (checkin === null) {
    return null;
  }
  const { figures, quote } = checkinGlance(checkin.answers);
  return (
    <>
      {figures.map((item) => (
        <Box
          key={item.questionId}
          row
          wrap
          align="center"
          gap={3}
          accessible
          testID={`client-last-checkin-${item.questionId}`}
        >
          <Column min="text">
            <Text variant="secondary" tone="secondary">
              {item.label}
            </Text>
          </Column>
          <Text variant="bodyStrong" numeric>
            {answerText(item.answer)}
          </Text>
        </Box>
      ))}
      {quote === null ? null : (
        <Text variant="secondary" numberOfLines={QUOTE_LINES} testID="client-last-checkin-quote">
          {t('checkins:review.client.last.quote', { text: quote })}
        </Text>
      )}
    </>
  );
}

/** El último check-in que envió un cliente, en el resumen de su ficha (ADR 0108): cuándo, si está por revisar, sus cifras y lo que escribió. Sin ninguno no sale. */
export function ClientLastCheckinCard({ clientId }: { clientId: string }) {
  const { t } = useTranslation(['checkins']);
  const router = useRouter();
  const records = useClientCheckins(clientId);
  useRefreshClientCheckinsOnFocus(clientId);
  useRefreshErrorToast(records);
  const last = records.data?.[0];
  if (records.data !== undefined && last === undefined) {
    return null;
  }
  return (
    <Card density="pro" testID="client-last-checkin">
      <Text variant="label" tone="secondary" accessibilityRole="header">
        {t('checkins:review.client.last.title')}
      </Text>
      {last === undefined ? (
        <QueryStatus
          query={records}
          loadingMessage={t('checkins:review.client.last.loading')}
          retryLabel={t('checkins:review.client.retry')}
          retryTestID="client-last-checkin-retry"
        />
      ) : (
        <>
          <Box row wrap justify="space-between" gap={2}>
            <Text variant="bodyStrong">
              {t('checkins:review.client.row.title', { date: formatLocalDay(last.dueOn) })}
            </Text>
            <Text variant="secondary" tone="secondary" testID="client-last-checkin-status">
              {last.status === 'reviewed'
                ? t('checkins:records.status.reviewed')
                : t('checkins:records.status.submitted')}
            </Text>
          </Box>
          <Glance checkinId={last.id} />
          <Button
            testID="client-last-checkin-open"
            variant="secondary"
            label={t('checkins:review.client.last.open')}
            onPress={() => {
              router.push({ pathname: '/professional/checkin/[id]', params: { id: last.id } });
            }}
          />
        </>
      )}
    </Card>
  );
}
