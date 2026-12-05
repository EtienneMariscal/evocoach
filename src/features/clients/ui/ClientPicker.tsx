import { FlashList } from '@shopify/flash-list';
import { useMemo, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { mapSupabaseError, type AppErrorCode } from '@/core/errors';
import { useTranslation } from '@/core/i18n';
import { isWaitingForNetwork } from '@/core/query';
import { formatLongDate } from '@/core/utils/format-date';
import type { PickedClient } from '@/features/plans';
import { Box, Button, Input, ListItem, Screen, Text } from '@/ui/primitives';
import { createStyles, useTheme } from '@/ui/theme';

import { filterClients, sortClients } from '../domain/client-list';
import { useClients } from '../hooks/use-clients';

const useStyles = createStyles((theme) => ({
  list: { padding: theme.density.pro.margin },
  header: { gap: theme.density.pro.cardGap, paddingBottom: theme.density.pro.cardGap },
  separator: { height: theme.borderWidth.default, backgroundColor: theme.color.border.subtle },
}));

function Separator() {
  const styles = useStyles();
  return <View style={styles.separator} />;
}

type Props = {
  /** El cliente que la persona ha tocado, con el nombre que se le enseña. */
  onSelect: (client: PickedClient) => void;
};

/**
 * El selector de clientes de «Asignar plantilla» (T4.16, ADR 0043): la misma lista con su buscador que la de clientes (los de
 * vínculo activo, por nombre, búsqueda sin tildes ni mayúsculas), donde tocar uno lo elige. Lo une a la pantalla de asignar la
 * ruta, no `plans` (ver ADR 0043).
 */
export function ClientPicker({ onSelect }: Props) {
  const { t } = useTranslation(['clients', 'errors']);
  const theme = useTheme();
  const styles = useStyles();
  const clients = useClients();
  const [query, setQuery] = useState('');

  const sorted = useMemo(
    () => (clients.data === undefined ? null : sortClients(clients.data)),
    [clients.data],
  );
  const visible = useMemo(
    () => (sorted === null ? [] : filterClients(sorted, query)),
    [sorted, query],
  );

  const failure: AppErrorCode | null =
    sorted !== null
      ? null
      : clients.isError
        ? mapSupabaseError(clients.error).code
        : isWaitingForNetwork(clients)
          ? 'network'
          : null;

  const header = (
    <View style={styles.header}>
      <Text variant="heading">{t('clients:picker.title')}</Text>
      <Input
        label={t('clients:search.label')}
        helper={t('clients:search.hint')}
        value={query}
        onChangeText={setQuery}
        inputMode="search"
        returnKeyType="search"
        autoCapitalize="none"
        autoCorrect={false}
      />
      {sorted === null ? null : (
        <Text tone="secondary" accessibilityLiveRegion="polite">
          {t('clients:count', { count: visible.length })}
        </Text>
      )}
    </View>
  );

  const empty =
    failure !== null ? (
      <Box gap={3}>
        <Text tone="danger" accessibilityRole="alert" accessibilityLiveRegion="polite">
          {t(`errors:${failure}`)}
        </Text>
        <Button
          variant="secondary"
          label={t('clients:retry')}
          onPress={() => {
            void clients.refetch();
          }}
        />
      </Box>
    ) : sorted === null ? (
      <Box row align="center" gap={3}>
        <ActivityIndicator color={theme.color.brand.primary} />
        <Text tone="secondary" accessibilityLiveRegion="polite">
          {t('clients:loading')}
        </Text>
      </Box>
    ) : (
      <Text tone="secondary">
        {sorted.length === 0 ? t('clients:picker.empty') : t('clients:noMatch')}
      </Text>
    );

  return (
    <Screen scroll={false} padded={false} density="pro">
      <FlashList
        testID="client-picker-list"
        data={visible}
        keyExtractor={(client) => client.linkId}
        renderItem={({ item }) => (
          <ListItem
            testID={`pick-client-${item.clientId}`}
            title={item.fullName ?? t('clients:unnamed')}
            subtitle={t('clients:since', { date: formatLongDate(item.startedAt) })}
            accessibilityHint={t('clients:picker.pickHint')}
            onPress={() => {
              onSelect({ clientId: item.clientId, name: item.fullName ?? t('clients:unnamed') });
            }}
          />
        )}
        ItemSeparatorComponent={Separator}
        ListHeaderComponent={header}
        ListEmptyComponent={empty}
        contentContainerStyle={styles.list}
        keyboardShouldPersistTaps="handled"
      />
    </Screen>
  );
}
