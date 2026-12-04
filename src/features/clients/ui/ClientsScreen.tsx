import { FlashList } from '@shopify/flash-list';
import { useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { mapSupabaseError, type AppErrorCode } from '@/core/errors';
import { useTranslation } from '@/core/i18n';
import { isWaitingForNetwork } from '@/core/query';
import { formatLongDate } from '@/core/utils/format-date';
import { useToast } from '@/features/feedback';
import { useEndLinkFlow } from '@/features/links';
import { Box, Button, Input, ListItem, Screen, Text } from '@/ui/primitives';
import { createStyles, useTheme } from '@/ui/theme';

import { filterClients, sortClients, type ClientSummary } from '../domain/client-list';
import { useClients, useRefreshClients } from '../hooks/use-clients';

const useStyles = createStyles((theme) => ({
  list: { padding: theme.density.pro.margin },
  header: { gap: theme.density.pro.cardGap, paddingBottom: theme.density.pro.cardGap },
  separator: { height: theme.borderWidth.default, backgroundColor: theme.color.border.subtle },
}));

function Separator() {
  const styles = useStyles();
  return <View style={styles.separator} />;
}

type RowProps = {
  client: ClientSummary;
  /** Este cliente se está desvinculando. */
  unlinking: boolean;
  /** Otro se está desvinculando: hasta que acabe no se pide otro (un segundo envío taparía el aviso del primero). */
  blocked: boolean;
  onOpen: (client: ClientSummary) => void;
  onUnlink: (client: ClientSummary) => void;
};

/** La fila abre la ficha (T4.6); «Desvincular» es un control aparte al lado, no un botón dentro del botón de la fila. */
function Row({ client, unlinking, blocked, onOpen, onUnlink }: RowProps) {
  const { t } = useTranslation(['clients']);
  const name = client.fullName ?? t('clients:unnamed');
  return (
    <ListItem
      title={name}
      subtitle={t('clients:since', { date: formatLongDate(client.startedAt) })}
      accessibilityHint={t('clients:openHint')}
      onPress={() => {
        onOpen(client);
      }}
      action={
        <Button
          variant="secondary"
          label={t('clients:unlink.action')}
          accessibilityLabel={t('clients:unlink.actionFor', { name })}
          loading={unlinking}
          disabled={blocked}
          onPress={() => {
            onUnlink(client);
          }}
        />
      }
    />
  );
}

/**
 * Los clientes del profesional (T3.4): los de vínculo activo, por nombre, con búsqueda sin tildes ni mayúsculas y la
 * invitación a mano. Es una `FlashList` (plan §3.1): con cientos de clientes solo se pintan las filas que se ven. «Estados»
 * (al día, inactivo) llegan con la adherencia y el panel (T5.11, T8.1, T8.3): hasta entonces todos son clientes vinculados.
 */
export function ClientsScreen() {
  const { t } = useTranslation(['clients', 'errors']);
  const theme = useTheme();
  const styles = useStyles();
  const router = useRouter();
  const clients = useClients();
  // Desvincular (T3.5, ADR 0028): confirma, termina el vínculo y vuelve a pedir la lista (la fila desaparece al instante: el
  // profesional ya no ve a ese cliente).
  const unlink = useEndLinkFlow(useRefreshClients());
  const [query, setQuery] = useState('');
  const { showError } = useToast();
  const { refetch } = clients;

  // Un refresco que falla con la lista ya cargada deja la lista (obsoleta) y avisa: sin esto, soltar el «tirar para refrescar»
  // y que nada cambie parecería que todo está al día. Cada fallo nuevo es un error nuevo, y avisa una vez.
  const refreshError = clients.isError && clients.data !== undefined ? clients.error : null;
  useEffect(() => {
    if (refreshError !== null) {
      showError(refreshError, {
        onRetry: () => {
          void refetch();
        },
      });
    }
  }, [refreshError, showError, refetch]);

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
      <Button
        label={t('clients:invite')}
        onPress={() => {
          router.push('/professional/invitations');
        }}
        fullWidth
      />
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
        {sorted.length === 0 ? t('clients:empty') : t('clients:noMatch')}
      </Text>
    );

  return (
    <Screen scroll={false} padded={false} density="pro">
      <FlashList
        testID="clients-list"
        data={visible}
        keyExtractor={(client) => client.linkId}
        // El estado de cada fila (la que se desvincula, las bloqueadas) viene de fuera de los datos: sin `extraData` la lista
        // no repinta las filas al cambiar.
        extraData={unlink.pendingLinkId}
        renderItem={({ item }) => (
          <Row
            client={item}
            unlinking={unlink.pendingLinkId === item.linkId}
            blocked={unlink.pendingLinkId !== null && unlink.pendingLinkId !== item.linkId}
            onOpen={(target) => {
              router.push(`/professional/client/${target.clientId}`);
            }}
            onUnlink={(target) => {
              unlink.confirm({
                side: 'professional',
                linkId: target.linkId,
                clientName: target.fullName ?? t('clients:unnamed'),
              });
            }}
          />
        )}
        ItemSeparatorComponent={Separator}
        ListHeaderComponent={header}
        ListEmptyComponent={empty}
        contentContainerStyle={styles.list}
        keyboardShouldPersistTaps="handled"
        refreshing={clients.isRefetching}
        onRefresh={() => {
          void clients.refetch();
        }}
      />
    </Screen>
  );
}
