import { FlashList } from '@shopify/flash-list';
import { useRouter } from 'expo-router';
import { useEffect } from 'react';
import { View } from 'react-native';

import { useTranslation } from '@/core/i18n';
import { formatLongDate } from '@/core/utils/format-date';
import { useToast } from '@/features/feedback';
import { useEndLinkFlow } from '@/features/links';
import { Button, ListItem, Screen } from '@/ui/primitives';

import type { ClientSummary } from '../domain/client-list';
import { useClientList } from '../hooks/use-client-list';
import { useRefreshClients } from '../hooks/use-clients';
import {
  ClientListEmpty,
  ClientListSeparator,
  ClientSearchFields,
  useClientListStyles,
} from './ClientListParts';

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
  const { t } = useTranslation(['clients']);
  const styles = useClientListStyles();
  const router = useRouter();
  const list = useClientList();
  const { clients, visible } = list;
  // Desvincular (T3.5, ADR 0028): confirma, termina el vínculo y vuelve a pedir la lista (la fila desaparece al instante: el
  // profesional ya no ve a ese cliente).
  const unlink = useEndLinkFlow(useRefreshClients());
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

  const header = (
    <View style={styles.header}>
      <Button
        label={t('clients:invite')}
        onPress={() => {
          router.push('/professional/invitations');
        }}
        fullWidth
      />
      <Button
        testID="clients-open-checkins"
        variant="secondary"
        label={t('clients:checkinsInbox.open')}
        accessibilityHint={t('clients:checkinsInbox.hint')}
        onPress={() => {
          router.push('/professional/checkins');
        }}
        fullWidth
      />
      <ClientSearchFields list={list} />
    </View>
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
        ItemSeparatorComponent={ClientListSeparator}
        ListHeaderComponent={header}
        ListEmptyComponent={<ClientListEmpty list={list} emptyText={t('clients:empty')} />}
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
