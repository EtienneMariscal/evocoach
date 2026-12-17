import { FlashList } from '@shopify/flash-list';
import { useRouter } from 'expo-router';
import { useEffect } from 'react';
import { View } from 'react-native';

import { useTranslation } from '@/core/i18n';
import { useToast } from '@/features/feedback';
import { Text, Screen } from '@/ui/primitives';

import { DASHBOARD_LIMIT } from '../domain/dashboard';
import { useDashboard } from '../hooks/use-dashboard';
import {
  DashboardEmpty,
  DashboardFilters,
  DashboardKpis,
  DashboardSeparator,
  RiskRow,
  useDashboardStyles,
} from './DashboardParts';

/**
 * El panel del profesional (T8.3, ADR 0071): arriba los números (adherencia media, inactivos, check-ins sin revisar), debajo los
 * filtros y la lista de sus clientes TAL COMO la ordena el servidor, por riesgo (inactivos primero, luego adherencia baja y check-ins
 * sin contestar). Es una `FlashList` como la de clientes: con cientos de filas solo se pintan las que se ven. Cada fila abre la ficha
 * del cliente. Se vuelve a leer al recuperar el foco la pestaña y al tirar de la lista.
 */
export function DashboardScreen() {
  const { t } = useTranslation(['dashboard']);
  const styles = useDashboardStyles();
  const router = useRouter();
  const panel = useDashboard();
  const { query, rows, summary, visible } = panel;
  const { showError } = useToast();
  const { refetch } = query;

  // Un refresco que falla con la lista ya cargada deja la lista (obsoleta) y avisa: sin esto, soltar el «tirar para refrescar» y que
  // nada cambie parecería que todo está al día. Cada fallo nuevo es un error nuevo, y avisa una vez.
  const refreshError = query.isError && query.data !== undefined ? query.error : null;
  useEffect(() => {
    if (refreshError !== null) {
      showError(refreshError, {
        onRetry: () => {
          void refetch();
        },
      });
    }
  }, [refreshError, showError, refetch]);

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
          <RiskRow
            row={item}
            onOpen={(target) => {
              router.push(`/professional/client/${target.clientId}`);
            }}
          />
        )}
        ItemSeparatorComponent={DashboardSeparator}
        ListHeaderComponent={header}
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
        onRefresh={() => {
          void query.refetch();
        }}
      />
    </Screen>
  );
}
