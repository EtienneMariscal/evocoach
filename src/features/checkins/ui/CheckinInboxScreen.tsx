import { useRouter } from 'expo-router';
import { Fragment, type ReactNode } from 'react';
import { View } from 'react-native';

import { useTranslation } from '@/core/i18n';
import { formatLocalDay, formatLongDate } from '@/core/utils/format-date';
import { QueryStatus } from '@/features/feedback';
import { Box, ListItem, Screen, StackHeader, Text } from '@/ui/primitives';
import { createStyles } from '@/ui/theme';

import { INBOX_LIMIT } from '../domain/records';
import { useCheckinInbox } from '../hooks/use-checkin-records';
import { useRefreshFailureToast } from '../hooks/use-refresh-failure-toast';

const useStyles = createStyles((theme) => ({
  list: { overflow: 'hidden' },
  separator: { height: theme.borderWidth.default, backgroundColor: theme.color.border.subtle },
}));

/**
 * La bandeja del profesional (T7.10, ADR 0067): los check-ins que sus clientes han enviado y aún no ha revisado, el que lleva más
 * tiempo esperando, primero. Cada fila abre las respuestas y el formulario del comentario. No se virtualiza: el repositorio trae
 * como mucho 100 (el panel con paginación llega con T8.2), y si llena el tope lo dice.
 */
export function CheckinInboxScreen() {
  const { t } = useTranslation(['checkins']);
  const router = useRouter();
  const styles = useStyles();
  const inbox = useCheckinInbox();
  useRefreshFailureToast(inbox);
  const items = inbox.data;

  let content: ReactNode;
  if (items === undefined) {
    content = (
      <QueryStatus
        query={inbox}
        loadingMessage={t('checkins:review.inbox.loading')}
        retryLabel={t('checkins:review.inbox.retry')}
      />
    );
  } else if (items.length === 0) {
    content = (
      <Text tone="secondary" testID="checkin-inbox-empty">
        {t('checkins:review.inbox.empty')}
      </Text>
    );
  } else {
    content = (
      <>
        <Text tone="secondary" accessibilityLiveRegion="polite" testID="checkin-inbox-count">
          {t('checkins:review.inbox.count', { count: items.length })}
        </Text>
        <Box bordered radius="lg" background="surface" style={styles.list}>
          {items.map((item, index) => (
            <Fragment key={item.id}>
              {index === 0 ? null : <View style={styles.separator} />}
              <ListItem
                testID={`checkin-inbox-${item.id}`}
                title={item.clientName ?? t('checkins:review.unnamed')}
                subtitle={t('checkins:review.inbox.row.subtitle', {
                  due: formatLocalDay(item.dueOn),
                  sent: formatLongDate(item.submittedAt),
                })}
                accessibilityHint={t('checkins:review.inbox.row.openHint')}
                onPress={() => {
                  router.push({ pathname: '/professional/checkin/[id]', params: { id: item.id } });
                }}
              />
            </Fragment>
          ))}
        </Box>
        {items.length >= INBOX_LIMIT ? (
          <Text tone="secondary">{t('checkins:review.inbox.limit', { count: INBOX_LIMIT })}</Text>
        ) : null}
      </>
    );
  }

  return (
    <>
      <StackHeader title={t('checkins:review.inbox.title')} />
      <Screen density="pro">
        <Text tone="secondary">{t('checkins:review.inbox.intro')}</Text>
        <Box gap={3} testID="checkin-inbox">
          {content}
        </Box>
      </Screen>
    </>
  );
}
