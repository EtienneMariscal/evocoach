import { FlashList } from '@shopify/flash-list';
import { useRouter } from 'expo-router';
import { useMemo } from 'react';
import { View } from 'react-native';

import { useTranslation } from '@/core/i18n';
import { formatLongDate } from '@/core/utils/format-date';
import { ClientStatusRow, useDashboardRows, type DashboardRow } from '@/features/dashboard';
import { usePullToRefresh } from '@/features/feedback';
import { Avatar, Button, ListItem, Screen, Text } from '@/ui/primitives';

import { groupClients, type ClientGroup, type ClientListItem } from '../domain/client-groups';
import { useClientFilter } from '../hooks/use-client-filter';
import { useClientList } from '../hooks/use-client-list';
import { ClientFilters } from './ClientFilters';
import {
  ClientListEmpty,
  ClientListSeparator,
  ClientSearchFields,
  useClientListStyles,
} from './ClientListParts';

type Item = ClientListItem<DashboardRow>;

function GroupHeader({ group, count }: { group: ClientGroup; count: number }) {
  const { t } = useTranslation(['clients']);
  return (
    <Text variant="heading" testID={`clients-group-${group}`}>
      {group === 'attention'
        ? t('clients:groups.attention', { count })
        : t('clients:groups.onTrack', { count })}
    </Text>
  );
}

/** La fila abre la ficha (T4.6). Con su fila del Panel dice cómo va; sin ella (aún no se sabe, o no entra en su tope), desde cuándo es cliente. */
function Row({
  item,
  onOpen,
}: {
  item: Extract<Item, { kind: 'client' }>;
  onOpen: (clientId: string) => void;
}) {
  const { t } = useTranslation(['clients']);
  const { client, status } = item;
  const open = () => {
    onOpen(client.clientId);
  };
  if (status !== null) {
    return <ClientStatusRow row={status} onOpen={open} />;
  }
  return (
    <ListItem
      card
      leading={<Avatar name={client.fullName} />}
      title={client.fullName ?? t('clients:unnamed')}
      subtitle={t('clients:since', { date: formatLongDate(client.startedAt) })}
      accessibilityHint={t('clients:openHint')}
      onPress={open}
    />
  );
}

/**
 * Los clientes del profesional (T3.4): los de vínculo activo, por nombre, con búsqueda sin tildes ni mayúsculas y la
 * invitación a mano. Es una `FlashList` (plan §3.1): con cientos de clientes solo se pintan las filas que se ven. Van en dos grupos
 * (ADR 0106): quienes requieren atención, que son los que llevan un aviso en el Panel, y el resto. Los filtros se suman a la búsqueda.
 * Desvincular está en la ficha.
 */
export function ClientsScreen() {
  const { t } = useTranslation(['clients']);
  const styles = useClientListStyles();
  const router = useRouter();
  const list = useClientList();
  const { clients } = list;
  const { rows, query: statuses } = useDashboardRows();
  const refreshStatuses = usePullToRefresh(statuses);
  const filter = useClientFilter(list, rows);
  const { visible } = filter;
  const refreshPlans = usePullToRefresh(filter.plans);
  const items = useMemo(() => groupClients(visible, rows), [visible, rows]);
  const onRefresh = usePullToRefresh(clients);

  const header = (
    <View style={styles.header}>
      <Button
        icon="userplus"
        label={t('clients:invite')}
        onPress={() => {
          router.push('/professional/invitations');
        }}
        fullWidth
      />
      <Button
        testID="clients-open-checkins"
        variant="secondary"
        icon="checkin"
        label={t('clients:checkinsInbox.open')}
        accessibilityHint={t('clients:checkinsInbox.hint')}
        onPress={() => {
          router.push('/professional/checkins');
        }}
        fullWidth
      />
      <ClientSearchFields list={{ ...list, visible }}>
        <ClientFilters filter={filter} />
      </ClientSearchFields>
    </View>
  );

  return (
    <Screen scroll={false} padded={false} density="pro">
      <FlashList
        testID="clients-list"
        data={items}
        keyExtractor={(item) => (item.kind === 'header' ? item.group : item.client.linkId)}
        getItemType={(item) => item.kind}
        renderItem={({ item }) =>
          item.kind === 'header' ? (
            <GroupHeader group={item.group} count={item.count} />
          ) : (
            <Row
              item={item}
              onOpen={(clientId) => {
                router.push(`/professional/client/${clientId}`);
              }}
            />
          )
        }
        ItemSeparatorComponent={ClientListSeparator}
        ListHeaderComponent={header}
        ListEmptyComponent={
          <ClientListEmpty
            list={list}
            emptyText={t('clients:empty')}
            {...(filter.selected === 'all' ? {} : { noMatchText: t('clients:filters.noMatch') })}
          />
        }
        contentContainerStyle={styles.list}
        keyboardShouldPersistTaps="handled"
        refreshing={clients.isRefetching}
        onRefresh={() => {
          onRefresh();
          refreshStatuses();
          refreshPlans();
        }}
      />
    </Screen>
  );
}
