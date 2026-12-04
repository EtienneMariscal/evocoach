import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator } from 'react-native';

import { mapSupabaseError, type AppErrorCode } from '@/core/errors';
import { useTranslation } from '@/core/i18n';
import { isWaitingForNetwork } from '@/core/query';
import { formatLongDate } from '@/core/utils/format-date';
import { Box, Button, Card, Screen, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';

import { CLIENT_TABS, DEFAULT_CLIENT_TAB, type ClientTab } from '../domain/client-tabs';
import { useClient } from '../hooks/use-clients';

/** La cabecera de la ficha, que está fuera de las pestañas de la zona del profesional. */
function ClientHeader({ title }: { title: string }) {
  const theme = useTheme();
  return (
    <Stack.Screen
      options={{
        headerShown: true,
        title,
        headerStyle: { backgroundColor: theme.color.bg.surface },
        headerTintColor: theme.color.text.primary,
        headerTitleStyle: { ...theme.typography.heading, color: theme.color.text.primary },
        contentStyle: { backgroundColor: theme.color.bg.canvas },
      }}
    />
  );
}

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
  name: string;
  startedAt: string;
};

/** Lo que enseña cada pestaña. Planes, seguimiento y check-ins se llenan en sus tareas: hasta entonces lo dicen. */
function ClientPanel({ tab, name, startedAt }: PanelProps) {
  const { t } = useTranslation(['clients']);
  if (tab === 'summary') {
    return (
      <Card density="pro" testID="client-panel-summary">
        <Text variant="heading">{name}</Text>
        <Text tone="secondary">{t('clients:since', { date: formatLongDate(startedAt) })}</Text>
        <Text tone="secondary">{t('clients:detail.summary.hint')}</Text>
      </Card>
    );
  }
  const messages: Record<Exclude<ClientTab, 'summary'>, string> = {
    plans: t('clients:detail.placeholder.plans', { name }),
    tracking: t('clients:detail.placeholder.tracking', { name }),
    checkins: t('clients:detail.placeholder.checkins', { name }),
  };
  return (
    <Card density="pro" testID={`client-panel-${tab}`}>
      <Text tone="secondary">{messages[tab]}</Text>
    </Card>
  );
}

/**
 * La ficha de un cliente del profesional (T4.6): su nombre en la cabecera y cuatro pestañas (Resumen, Planes, Seguimiento y
 * Check-ins). El cliente se lee bajo RLS por el id de su cuenta: si el vínculo terminó o es de otro profesional, no sale
 * (se dice «no existe o ya no es tu cliente», sin distinguir los casos). El contenido de las tres últimas pestañas llega con sus
 * tareas; la ficha ya deja su sitio.
 */
export function ClientScreen() {
  const { t } = useTranslation(['clients', 'errors']);
  const theme = useTheme();
  const params = useLocalSearchParams<{ id: string }>();
  const id = Array.isArray(params.id) ? (params.id[0] ?? '') : params.id;
  const client = useClient(id);
  const [tab, setTab] = useState<ClientTab>(DEFAULT_CLIENT_TAB);

  const header = <ClientHeader title={t('clients:detail.title')} />;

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
      <ClientHeader title={name} />
      <Screen density="pro">
        <ClientTabs tab={tab} onChange={setTab} />
        <ClientPanel tab={tab} name={name} startedAt={client.data.startedAt} />
      </Screen>
    </>
  );
}
