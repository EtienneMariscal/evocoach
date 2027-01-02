import { FlashList } from '@shopify/flash-list';
import { useRouter } from 'expo-router';
import { View } from 'react-native';

import { useTranslation } from '@/core/i18n';
import { AnnouncementCards } from '@/features/announcements';
import { usePullToRefresh, useRefreshErrorToast } from '@/features/feedback';
import { Text, Screen } from '@/ui/primitives';

import { DASHBOARD_LIMIT } from '../domain/dashboard';
import { useDashboard } from '../hooks/use-dashboard';
import { ClientStatusRow } from './ClientStatusRow';
import {
  DashboardEmpty,
  DashboardFilters,
  DashboardKpis,
  DashboardSeparator,
  useDashboardStyles,
} from './DashboardParts';

/**
 * El panel del profesional (T8.3, ADR 0071): arriba los números (adherencia media, inactivos, check-ins sin revisar), debajo los
 * filtros y la lista de sus clientes TAL COMO la ordena el servidor, por riesgo (inactivos primero, luego adherencia baja y check-ins
 * sin contestar). Es una `FlashList` como la de clientes: con cientos de filas solo se pintan las que se ven. Cada fila abre la ficha
 * del cliente. Encima de todo, también sin clientes, van los avisos nuestros sin leer (ADR 0115). Se vuelve a leer al recuperar el foco la pestaña y al tirar de la lista.
 */
export function DashboardScreen() {
  const { t } = useTranslation(['dashboard']);
  const styles = useDashboardStyles();
  const router = useRouter();
  const panel = useDashboard();
  const { query, rows, summary, visible } = panel;
  useRefreshErrorToast(query);
  const onRefresh = usePullToRefresh(query);

  const header =
    rows === null || summary === null || rows.length === 0 ? null : (
      <View style={styles.header}>
        <DashboardKpis summary={summary} />
        <DashboardFilters panel={panel} />
        <Text tone="secondary" accessibilityLiveRegion="polite">
          {t('dashboard:count', { count: visible.length })}
        </Text>
        {panel.capped ? (
          <Text tone="secondary">{t('dashboard:capped', { limit: DASHBOARD_LIMIT })}</Text>
        ) : null}
      </View>
    );

  return (
    <Screen scroll={false} padded={false} density="pro">
      <FlashList
        testID="dashboard-list"
        data={visible}
        keyExtractor={(row) => row.clientId}
        renderItem={({ item }) => (
          <ClientStatusRow
            row={item}
            onOpen={(target) => {
              router.push(`/professional/client/${target.clientId}`);
            }}
          />
        )}
        ItemSeparatorComponent={DashboardSeparator}
        ListHeaderComponent={
          <>
            <AnnouncementCards density="pro" separator={<DashboardSeparator />} />
            {header}
          </>
        }
        ListEmptyComponent={
          <DashboardEmpty
            panel={panel}
            onInvite={() => {
              router.push('/professional/invitations');
            }}
          />
        }
        contentContainerStyle={styles.list}
        refreshing={query.isRefetching}
        onRefresh={onRefresh}
      />
    </Screen>
  );
}
