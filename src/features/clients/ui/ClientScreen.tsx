import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState, type ReactNode } from 'react';

import { useTranslation } from '@/core/i18n';
import { formatLongDate } from '@/core/utils/format-date';
import { useLogClientAccess } from '@/features/access';
import { ClientCheckinsPanel } from '@/features/checkins';
import { ClientAdherenceRing, ClientStatusCard } from '@/features/dashboard';
import { QueryStatus, useRefreshErrorToast } from '@/features/feedback';
import { useEndLinkFlow } from '@/features/links';
import { CurrentPlansCard, PlansPanel } from '@/features/plans';
import { Avatar, Box, Button, Column, Screen, StackHeader, Text } from '@/ui/primitives';

import type { ClientSummary } from '../domain/client-list';
import { CLIENT_TABS, DEFAULT_CLIENT_TAB, type ClientTab } from '../domain/client-tabs';
import { useClient, useRefreshClients } from '../hooks/use-clients';
import { ClientTrackingPanel } from './ClientTrackingPanel';

type TabsProps = {
  tab: ClientTab;
  onChange: (tab: ClientTab) => void;
};

/** Las pestañas de la ficha: botones en fila que pasan a otra línea con la fuente grande. La activa va rellena y lo dice. */
function ClientTabs({ tab, onChange }: TabsProps) {
  const { t } = useTranslation(['clients']);
  const labels: Record<ClientTab, string> = {
    summary: t('clients:detail.tabs.summary'),
    plans: t('clients:detail.tabs.plans'),
    tracking: t('clients:detail.tabs.tracking'),
    checkins: t('clients:detail.tabs.checkins'),
  };
  return (
    <Box row wrap gap={2}>
      {CLIENT_TABS.map((item) => {
        const selected = item === tab;
        return (
          <Button
            key={item}
            testID={`client-tab-${item}`}
            variant={selected ? 'primary' : 'secondary'}
            label={labels[item]}
            accessibilityLabel={
              selected ? t('clients:detail.tabs.selected', { name: labels[item] }) : labels[item]
            }
            onPress={() => {
              onChange(item);
            }}
          />
        );
      })}
    </Box>
  );
}

/** Quién es (ADR 0106): iniciales, nombre, desde cuándo es cliente y el anillo de su adherencia. Se ve en las cuatro pestañas. */
function ClientHeader({ client, name }: { client: ClientSummary; name: string }) {
  const { t } = useTranslation(['clients']);
  return (
    <Box row wrap align="center" gap={3} testID="client-header">
      <Avatar size="lg" name={client.fullName} />
      <Column min="text">
        <Text variant="heading">{name}</Text>
        <Text variant="secondary" tone="secondary">
          {t('clients:since', { date: formatLongDate(client.startedAt) })}
        </Text>
      </Column>
      <ClientAdherenceRing clientId={client.clientId} />
    </Box>
  );
}

type PanelProps = {
  tab: ClientTab;
  clientId: string;
  name: string;
  unlink: ReactNode;
};

/**
 * Lo que enseña cada pestaña. «Resumen» lleva cómo va el cliente (los datos de su fila del Panel), sus planes vigentes y, al final, «Desvincular». «Check-ins» lleva el cuestionario asignado y su día (T7.7) y los check-ins que el cliente ha enviado,
 * con su revisión (T7.10).
 */
function ClientPanel({ tab, clientId, name, unlink }: PanelProps) {
  if (tab === 'summary') {
    return (
      <Box gap={3} testID="client-panel-summary">
        <ClientStatusCard clientId={clientId} />
        <CurrentPlansCard clientId={clientId} />
        {unlink}
      </Box>
    );
  }
  if (tab === 'plans') {
    return <PlansPanel clientId={clientId} />;
  }
  if (tab === 'tracking') {
    return <ClientTrackingPanel clientId={clientId} />;
  }
  return <ClientCheckinsPanel clientId={clientId} clientName={name} />;
}

/**
 * La ficha de un cliente del profesional (T4.6): quién es y cuatro pestañas (Resumen, Planes, Seguimiento y
 * Check-ins). El cliente se lee bajo RLS por el id de su cuenta: si el vínculo terminó o es de otro profesional, no sale
 * (se dice «no existe o ya no es tu cliente», sin distinguir los casos). Seguimiento (T5.10) es de solo lectura; Check-ins lleva el
 * cuestionario asignado y los check-ins recibidos (T7.7, T7.10). Abrirla queda anotado a la vista del cliente (T9.7).
 */
export function ClientScreen() {
  const { t } = useTranslation(['clients']);
  const params = useLocalSearchParams<{ id: string }>();
  const id = Array.isArray(params.id) ? (params.id[0] ?? '') : params.id;
  const client = useClient(id);
  useRefreshErrorToast(client);
  useLogClientAccess(
    client.data ? { action: 'view_client', clientId: client.data.clientId } : null,
  );
  const [tab, setTab] = useState<ClientTab>(DEFAULT_CLIENT_TAB);

  const header = <StackHeader title={t('clients:detail.title')} />;

  // Desvincular (T3.5, ADR 0028): confirma, termina el vínculo y vuelve a la pantalla de la que se vino, porque ya no hay ficha que ver.
  const unlink = useEndLinkFlow(useRefreshClients());
  const router = useRouter();
  const { ended } = unlink;
  useEffect(() => {
    if (ended) {
      if (router.canGoBack()) {
        router.back();
      } else {
        router.replace('/professional/clients');
      }
    }
  }, [ended, router]);

  if (client.data === undefined) {
    return (
      <>
        {header}
        <Screen density="pro">
          <QueryStatus
            query={client}
            loadingMessage={t('clients:detail.loading')}
            retryLabel={t('clients:retry')}
          />
        </Screen>
      </>
    );
  }

  if (client.data === null) {
    return (
      <>
        {header}
        <Screen density="pro">
          {/* Recién desvinculado, mientras se vuelve: no es un fallo. */}
          {ended || unlink.pendingLinkId !== null ? null : (
            <Text tone="danger" accessibilityRole="alert" accessibilityLiveRegion="polite">
              {t('clients:detail.notFound')}
            </Text>
          )}
        </Screen>
      </>
    );
  }

  const { data } = client;
  const name = data.fullName ?? t('clients:unnamed');
  return (
    <>
      {header}
      <Screen density="pro">
        <ClientHeader client={data} name={name} />
        <ClientTabs tab={tab} onChange={setTab} />
        <ClientPanel
          tab={tab}
          clientId={data.clientId}
          name={name}
          unlink={
            <Button
              testID="client-unlink"
              variant="secondary"
              label={t('clients:unlink.action')}
              accessibilityLabel={t('clients:unlink.actionFor', { name })}
              loading={unlink.pendingLinkId !== null}
              onPress={() => {
                unlink.confirm({ side: 'professional', linkId: data.linkId, clientName: name });
              }}
              fullWidth
            />
          }
        />
      </Screen>
    </>
  );
}
