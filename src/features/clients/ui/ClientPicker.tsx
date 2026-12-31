import { FlashList } from '@shopify/flash-list';
import { View } from 'react-native';

import { useTranslation } from '@/core/i18n';
import { formatLongDate } from '@/core/utils/format-date';
import type { PickedClient } from '@/features/plans';
import { Avatar, ListItem, Screen, Text } from '@/ui/primitives';

import { useClientList } from '../hooks/use-client-list';
import {
  ClientListEmpty,
  ClientListSeparator,
  ClientSearchFields,
  useClientListStyles,
} from './ClientListParts';

type Props = {
  /** El cliente que la persona ha tocado, con el nombre que se le enseña. */
  onSelect: (client: PickedClient) => void;
};

/**
 * El selector de clientes de «Asignar plantilla» (T4.16, ADR 0043): la misma lista con su buscador que la de clientes (los de
 * vínculo activo, por nombre, búsqueda sin tildes ni mayúsculas; comparten `useClientList` y `ClientListParts`), donde tocar uno
 * lo elige. Lo une a la pantalla de asignar la ruta, no `plans` (ver ADR 0043).
 */
export function ClientPicker({ onSelect }: Props) {
  const { t } = useTranslation(['clients']);
  const styles = useClientListStyles();
  const list = useClientList();

  const header = (
    <View style={styles.header}>
      <Text variant="heading">{t('clients:picker.title')}</Text>
      <ClientSearchFields list={list} />
    </View>
  );

  return (
    <Screen scroll={false} padded={false} density="pro">
      <FlashList
        testID="client-picker-list"
        data={list.visible}
        keyExtractor={(client) => client.linkId}
        renderItem={({ item }) => (
          <ListItem
            card
            leading={<Avatar name={item.fullName} />}
            testID={`pick-client-${item.clientId}`}
            title={item.fullName ?? t('clients:unnamed')}
            subtitle={t('clients:since', { date: formatLongDate(item.startedAt) })}
            accessibilityHint={t('clients:picker.pickHint')}
            onPress={() => {
              onSelect({ clientId: item.clientId, name: item.fullName ?? t('clients:unnamed') });
            }}
          />
        )}
        ItemSeparatorComponent={ClientListSeparator}
        ListHeaderComponent={header}
        ListEmptyComponent={<ClientListEmpty list={list} emptyText={t('clients:picker.empty')} />}
        contentContainerStyle={styles.list}
        keyboardShouldPersistTaps="handled"
      />
    </Screen>
  );
}
