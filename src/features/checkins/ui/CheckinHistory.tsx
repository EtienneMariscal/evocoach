import { useRouter } from 'expo-router';
import { Fragment, type ReactNode } from 'react';
import { View } from 'react-native';

import { useTranslation } from '@/core/i18n';
import { formatLocalDay } from '@/core/utils/format-date';
import { QueryStatus } from '@/features/feedback';
import { Box, ListItem, Text } from '@/ui/primitives';
import { createStyles } from '@/ui/theme';

import type { CheckinRecord } from '../domain/records';
import { useMyCheckins, useRefreshMyCheckinsOnFocus } from '../hooks/use-checkin-records';
import { useRefreshFailureToast } from '../hooks/use-refresh-failure-toast';

const useStyles = createStyles((theme) => ({
  list: { overflow: 'hidden' },
  separator: { height: theme.borderWidth.default, backgroundColor: theme.color.border.subtle },
}));

/**
 * Los check-ins que el cliente ya envió (T7.10, ADR 0067), el más reciente primero, cada uno con su estado en texto: enviado, a la
 * espera de que su profesional lo revise, o revisado (y si trae comentario, lo dice). Cada fila abre sus respuestas y el comentario.
 * Se vuelve a leer al recuperar el foco de la pestaña: así el comentario aparece sin reiniciar la app. Un check-in recién enviado
 * desde el móvil sin red sale aquí cuando llega al servidor; hasta entonces (`waiting`) un texto dice que está enviado y espera.
 */
export function CheckinHistory({ waiting }: { waiting: boolean }) {
  const { t } = useTranslation(['checkins']);
  const router = useRouter();
  const styles = useStyles();
  const records = useMyCheckins();
  useRefreshMyCheckinsOnFocus();
  useRefreshFailureToast(records);
  const items = records.data;

  const status = (record: CheckinRecord): string => {
    if (record.status === 'submitted') {
      return t('checkins:client.history.status.submitted');
    }
    return record.feedback === null
      ? t('checkins:client.history.status.reviewed')
      : t('checkins:client.history.status.reviewedWithFeedback');
  };

  let content: ReactNode;
  if (items === undefined) {
    content = (
      <QueryStatus
        query={records}
        loadingMessage={t('checkins:client.history.loading')}
        retryLabel={t('checkins:client.history.retry')}
      />
    );
  } else if (items.length === 0) {
    content = waiting ? null : (
      <Text tone="secondary" testID="checkin-history-empty">
        {t('checkins:client.history.empty')}
      </Text>
    );
  } else {
    content = (
      <Box bordered radius="lg" background="surface" style={styles.list}>
        {items.map((record, index) => (
          <Fragment key={record.id}>
            {index === 0 ? null : <View style={styles.separator} />}
            <ListItem
              testID={`checkin-history-${record.id}`}
              title={t('checkins:client.history.row.title', { date: formatLocalDay(record.dueOn) })}
              subtitle={status(record)}
              accessibilityHint={t('checkins:client.history.row.openHint')}
              onPress={() => {
                router.push({ pathname: '/client/checkin/sent/[id]', params: { id: record.id } });
              }}
            />
          </Fragment>
        ))}
      </Box>
    );
  }

  return (
    <Box gap={3} testID="checkin-history">
      <Text variant="heading" accessibilityRole="header">
        {t('checkins:client.history.title')}
      </Text>
      {waiting ? (
        <Text testID="checkin-waiting">{t('checkins:client.history.waiting')}</Text>
      ) : null}
      {content}
    </Box>
  );
}
