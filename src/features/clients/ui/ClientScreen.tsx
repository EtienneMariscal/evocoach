import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator } from 'react-native';

import { mapSupabaseError, type AppErrorCode } from '@/core/errors';
import { useTranslation } from '@/core/i18n';
import { isWaitingForNetwork } from '@/core/query';
import { formatLongDate } from '@/core/utils/format-date';
import { useLogClientAccess } from '@/features/access';
import { ClientCheckinsPanel } from '@/features/checkins';
import { ClientStatusCard } from '@/features/dashboard';
import { CurrentPlansCard, PlansPanel } from '@/features/plans';
import { Box, Button, Card, Screen, StackHeader, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';

import { CLIENT_TABS, DEFAULT_CLIENT_TAB, type ClientTab } from '../domain/client-tabs';
import { useClient } from '../hooks/use-clients';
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

type PanelProps = {
  tab: ClientTab;
  clientId: string;
  name: string;
  startedAt: string;
};

/**
 * Lo que enseña cada pestaña. «Resumen» lleva cómo va el cliente (los datos de su fila del Panel) y sus planes vigentes. «Check-ins» lleva el cuestionario asignado y su día (T7.7) y los check-ins que el cliente ha enviado,
 * con su revisión (T7.10).
 */
function ClientPanel({ tab, clientId, name, startedAt }: PanelProps) {
  const { t } = useTranslation(['clients']);
  if (tab === 'summary') {
    return (
      <Box gap={3} testID="client-panel-summary">
        <Card density="pro">
          <Text variant="heading">{name}</Text>
          <Text tone="secondary">{t('clients:since', { date: formatLongDate(startedAt) })}</Text>
        </Card>
        <ClientStatusCard clientId={clientId} />
        <CurrentPlansCard clientId={clientId} />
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
 * La ficha de un cliente del profesional (T4.6): su nombre en la cabecera y cuatro pestañas (Resumen, Planes, Seguimiento y
 * Check-ins). El cliente se lee bajo RLS por el id de su cuenta: si el vínculo terminó o es de otro profesional, no sale
 * (se dice «no existe o ya no es tu cliente», sin distinguir los casos). Seguimiento (T5.10) es de solo lectura; Check-ins lleva el
 * cuestionario asignado y los check-ins recibidos (T7.7, T7.10). Abrirla queda anotado a la vista del cliente (T9.7).
 */
export function ClientScreen() {
  const { t } = useTranslation(['clients', 'errors']);
  const theme = useTheme();
  const params = useLocalSearchParams<{ id: string }>();
  const id = Array.isArray(params.id) ? (params.id[0] ?? '') : params.id;
  const client = useClient(id);
  useLogClientAccess(
    client.data ? { action: 'view_client', clientId: client.data.clientId } : null,
  );
  const [tab, setTab] = useState<ClientTab>(DEFAULT_CLIENT_TAB);

  const header = <StackHeader title={t('clients:detail.title')} />;

  if (client.data === undefined) {
    const failure: AppErrorCode | null = client.isError
      ? mapSupabaseError(client.error).code
      : isWaitingForNetwork(client)
        ? 'network'
        : null;
    return (
      <>
        {header}
        <Screen density="pro">
          {failure !== null ? (
            <Box gap={3}>
              <Text tone="danger" accessibilityRole="alert" accessibilityLiveRegion="polite">
                {t(`errors:${failure}`)}
              </Text>
              <Button
                variant="secondary"
                label={t('clients:retry')}
                onPress={() => {
                  void client.refetch();
                }}
              />
            </Box>
          ) : (
            <Box row align="center" gap={3}>
              <ActivityIndicator color={theme.color.brand.primary} />
              <Text tone="secondary" accessibilityLiveRegion="polite">
                {t('clients:detail.loading')}
              </Text>
            </Box>
          )}
        </Screen>
      </>
    );
  }

  if (client.data === null) {
    return (
      <>
        {header}
        <Screen density="pro">
          <Text tone="danger" accessibilityRole="alert" accessibilityLiveRegion="polite">
            {t('clients:detail.notFound')}
          </Text>
        </Screen>
      </>
    );
  }

  const name = client.data.fullName ?? t('clients:unnamed');
  return (
    <>
      <StackHeader title={name} />
      <Screen density="pro">
        <ClientTabs tab={tab} onChange={setTab} />
        <ClientPanel
          tab={tab}
          clientId={client.data.clientId}
          name={name}
          startedAt={client.data.startedAt}
        />
      </Screen>
    </>
  );
}
