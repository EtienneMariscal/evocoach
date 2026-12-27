import type { ReactNode } from 'react';

import { useTranslation } from '@/core/i18n';
import { formatLongDate, formatTime } from '@/core/utils/format-date';
import { QueryStatus, useRefreshErrorToast } from '@/features/feedback';
import { ListItem, RowList, Screen, StackHeader, Text } from '@/ui/primitives';

import { ACCESS_LIST_LIMIT, type AccessRecord } from '../domain/access';
import { useAccessLog } from '../hooks/use-access-log';

function AccessRow({ record: { id, at, kind, actorName } }: { record: AccessRecord }) {
  const { t } = useTranslation(['access']);
  return (
    <ListItem
      testID={`access-${id}`}
      title={t(`access:kinds.${kind}`)}
      subtitle={t('access:row', {
        name: actorName ?? t('access:deletedActor'),
        date: formatLongDate(at),
        time: formatTime(at),
      })}
    />
  );
}

/**
 * Quién ha abierto los datos del cliente, qué y cuándo (T9.7, ADR 0092). Dice también lo que NO se anota: la lista no es una prueba de todos los accesos y no se
 * puede dar a entender que lo sea.
 */
export function AccessLogScreen() {
  const { t } = useTranslation(['access']);
  const log = useAccessLog();
  useRefreshErrorToast(log);
  const records = log.data;

  let content: ReactNode;
  if (records === undefined) {
    content = (
      <QueryStatus
        query={log}
        loadingMessage={t('access:loading')}
        retryLabel={t('access:retry')}
      />
    );
  } else if (records.length === 0) {
    content = <Text testID="access-log-empty">{t('access:empty')}</Text>;
  } else {
    content = (
      <>
        <RowList>
          {records.map((record) => (
            <AccessRow key={record.id} record={record} />
          ))}
        </RowList>
        {records.length < ACCESS_LIST_LIMIT ? null : (
          <Text tone="secondary" testID="access-log-limit">
            {t('access:limit', { count: ACCESS_LIST_LIMIT })}
          </Text>
        )}
      </>
    );
  }

  return (
    <>
      <StackHeader title={t('access:title')} />
      <Screen testID="access-log">
        <Text>{t('access:description')}</Text>
        <Text tone="secondary">{t('access:notLogged')}</Text>
        {content}
      </Screen>
    </>
  );
}
