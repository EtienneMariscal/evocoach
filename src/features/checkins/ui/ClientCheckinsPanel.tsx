import { useRouter } from 'expo-router';
import { Fragment, type ReactNode } from 'react';
import { View } from 'react-native';

import { useTranslation } from '@/core/i18n';
import { formatLocalDay, formatLongDate } from '@/core/utils/format-date';
import { QueryStatus } from '@/features/feedback';
import { Box, ListItem, Text } from '@/ui/primitives';
import { createStyles } from '@/ui/theme';

import type { CheckinRecord } from '../domain/records';
import { useClientCheckins } from '../hooks/use-checkin-records';
import { useRefreshFailureToast } from '../hooks/use-refresh-failure-toast';
import { CheckinAssignmentCard } from './CheckinAssignmentCard';

const useStyles = createStyles((theme) => ({
  list: { overflow: 'hidden' },
  separator: { height: theme.borderWidth.default, backgroundColor: theme.color.border.subtle },
}));

type Props = {
  clientId: string;
  clientName: string;
};

/**
 * La pestaña «Check-ins» de la ficha de un cliente (T7.10, ADR 0067): el cuestionario asignado y su día (T7.7) y, debajo, los
 * check-ins que el cliente ha enviado, el más reciente primero, con su estado en texto (por revisar o revisado). Cada fila abre las
 * respuestas. El pendiente de responder no sale: aún no hay nada que ver.
 */
export function ClientCheckinsPanel({ clientId, clientName }: Props) {
  const { t } = useTranslation(['checkins']);
  const router = useRouter();
  const styles = useStyles();
  const records = useClientCheckins(clientId);
  useRefreshFailureToast(records);
  const items = records.data;

  const subtitle = (record: CheckinRecord): string => {
    if (record.reviewedAt === null) {
      return t('checkins:review.client.row.submitted', {
        sent: formatLongDate(record.submittedAt),
      });
    }
    const reviewed = formatLongDate(record.reviewedAt);
    return record.feedback === null
      ? t('checkins:review.client.row.reviewed', { reviewed })
      : t('checkins:review.client.row.reviewedWithFeedback', { reviewed });
  };

  let received: ReactNode;
  if (items === undefined) {
    received = (
      <QueryStatus
        query={records}
        loadingMessage={t('checkins:review.client.loading')}
        retryLabel={t('checkins:review.client.retry')}
      />
    );
  } else if (items.length === 0) {
    received = (
      <Text tone="secondary" testID="client-checkins-empty">
        {t('checkins:review.client.empty', { name: clientName })}
      </Text>
    );
  } else {
    received = (
      <Box bordered radius="lg" background="surface" style={styles.list}>
        {items.map((record, index) => (
          <Fragment key={record.id}>
            {index === 0 ? null : <View style={styles.separator} />}
            <ListItem
              testID={`client-checkin-${record.id}`}
              title={t('checkins:review.client.row.title', { date: formatLocalDay(record.dueOn) })}
              subtitle={subtitle(record)}
              accessibilityHint={t('checkins:review.client.row.openHint')}
              onPress={() => {
                router.push({ pathname: '/professional/checkin/[id]', params: { id: record.id } });
              }}
            />
          </Fragment>
        ))}
      </Box>
    );
  }

  return (
    <Box gap={3} testID="client-panel-checkins">
      <CheckinAssignmentCard clientId={clientId} clientName={clientName} />
      <Text variant="heading" accessibilityRole="header">
        {t('checkins:review.client.title')}
      </Text>
      <Box gap={3} testID="client-checkins-received">
        {received}
      </Box>
    </Box>
  );
}
