import { View } from 'react-native';

import { useTranslation } from '@/core/i18n';
import { QueryStatus } from '@/features/feedback';
import { Box, Button, Card, Column, Icon, Text, type IconName } from '@/ui/primitives';
import { createStyles } from '@/ui/theme';

import {
  DASHBOARD_FILTERS,
  activityStatus,
  type DashboardFilter,
  type DashboardFlag,
  type DashboardRow,
  type DashboardSummary,
} from '../domain/dashboard';
import type { DashboardPanel } from '../hooks/use-dashboard';

/** Lo que comparten las piezas del panel: relleno de la lista, cabecera y separación entre filas. */
export const useDashboardStyles = createStyles((theme) => ({
  list: { padding: theme.density.pro.margin },
  header: { gap: theme.density.pro.cardGap, paddingBottom: theme.density.pro.cardGap },
  separator: { height: theme.density.pro.cardGap },
  // El texto de una bandera salta de línea antes que salirse de la tarjeta.
  flag: { flexShrink: 1 },
}));

export function DashboardSeparator() {
  const styles = useDashboardStyles();
  return <View style={styles.separator} />;
}

type MetricProps = {
  label: string;
  value: string;
  caption?: string;
  testID: string;
};

/** Una cifra con su nombre: un solo elemento para el lector de pantalla («Clientes inactivos: 3»). */
export function Metric({ label, value, caption, testID }: MetricProps) {
  const { t } = useTranslation(['dashboard']);
  return (
    <Box
      row
      wrap
      justify="space-between"
      align="center"
      gap={3}
      accessible
      accessibilityLabel={
        caption === undefined
          ? t('dashboard:kpi.a11y', { label, value })
          : t('dashboard:kpi.a11yWithCaption', { label, value, caption })
      }
      testID={testID}
    >
      <Column min="text">
        <Text>{label}</Text>
        {caption === undefined ? null : (
          <Text variant="caption" tone="secondary">
            {caption}
          </Text>
        )}
      </Column>
      <Text variant="heading" accessibilityRole="text" numeric>
        {value}
      </Text>
    </Box>
  );
}

/** Los números de arriba: adherencia media, clientes inactivos y check-ins sin revisar (plan §5.1). */
export function DashboardKpis({ summary }: { summary: DashboardSummary }) {
  const { t } = useTranslation(['dashboard']);
  return (
    <Card density="pro" testID="dashboard-kpis">
      <Metric
        testID="dashboard-kpi-adherence"
        label={t('dashboard:kpi.adherence.label')}
        value={
          summary.adherenceAverage === null
            ? t('dashboard:kpi.adherence.none')
            : t('dashboard:kpi.adherence.value', { percent: summary.adherenceAverage })
        }
        caption={
          summary.adherenceSample === 0
            ? t('dashboard:kpi.adherence.noBasis')
            : t('dashboard:kpi.adherence.basis', { count: summary.adherenceSample })
        }
      />
      <Metric
        testID="dashboard-kpi-inactive"
        label={t('dashboard:kpi.inactive.label')}
        value={String(summary.inactive)}
        caption={t('dashboard:kpi.inactive.basis', { count: summary.clients })}
      />
      <Metric
        testID="dashboard-kpi-to-review"
        label={t('dashboard:kpi.toReview.label')}
        value={String(summary.checkinsToReview)}
      />
    </Card>
  );
}

/**
 * Un botón por filtro con el número de clientes que cumple: el de la selección va relleno y además dice «seleccionado» (el estado
 * no va solo por color), como el selector de la biblioteca.
 */
export function DashboardFilters({ panel }: { panel: DashboardPanel }) {
  const { t } = useTranslation(['dashboard']);
  const { counts, filter, setFilter } = panel;
  if (counts === null) {
    return null;
  }
  const names: Record<DashboardFilter, string> = {
    all: t('dashboard:filters.all'),
    inactive: t('dashboard:filters.inactive'),
    low_adherence: t('dashboard:filters.low_adherence'),
    checkins: t('dashboard:filters.checkins'),
  };
  return (
    <Box row wrap gap={2}>
      {DASHBOARD_FILTERS.map((item) => {
        const selected = item === filter;
        const name = names[item];
        const count = counts[item];
        return (
          <Button
            key={item}
            testID={`dashboard-filter-${item}`}
            variant={selected ? 'primary' : 'secondary'}
            label={t('dashboard:filters.withCount', { name, count })}
            accessibilityLabel={
              selected
                ? t('dashboard:filters.a11ySelected', { name, count })
                : t('dashboard:filters.a11y', { name, count })
            }
            onPress={() => {
              setFilter(item);
            }}
          />
        );
      })}
    </Box>
  );
}

/** Cómo se pinta cada bandera: un icono y un tono además del texto, porque el estado no va solo por color. */
const FLAG_MARKS = {
  inactive: { icon: 'alert', tone: 'danger' },
  low_adherence: { icon: 'alert', tone: 'danger' },
  checkin_overdue: { icon: 'checkin', tone: 'warning' },
  checkin_to_review: { icon: 'checkin', tone: 'info' },
} as const satisfies Record<DashboardFlag, { icon: IconName; tone: 'danger' | 'warning' | 'info' }>;

export function useActivityText() {
  const { t } = useTranslation(['dashboard']);
  return (row: DashboardRow): string => {
    const status = activityStatus(row);
    switch (status.kind) {
      case 'today':
        return t('dashboard:row.activity.today');
      case 'yesterday':
        return t('dashboard:row.activity.yesterday');
      case 'days':
        return t('dashboard:row.activity.days', { count: status.days });
      case 'neverToday':
        return t('dashboard:row.activity.neverToday');
      case 'never':
        return t('dashboard:row.activity.never', { count: status.days });
    }
  };
}

export function useFlagText() {
  const { t } = useTranslation(['dashboard']);
  return (flag: DashboardFlag, row: DashboardRow): string => {
    switch (flag) {
      case 'inactive':
        return t('dashboard:flags.inactive');
      case 'low_adherence':
        return t('dashboard:flags.low_adherence');
      case 'checkin_overdue':
        return t('dashboard:flags.checkin_overdue', { count: row.checkinsOverdue });
      case 'checkin_to_review':
        return t('dashboard:flags.checkin_to_review', { count: row.checkinsToReview });
    }
  };
}

type FlagBadgeProps = { flag: DashboardFlag; text: string };

export function FlagBadge({ flag, text }: FlagBadgeProps) {
  const styles = useDashboardStyles();
  const mark = FLAG_MARKS[flag];
  return (
    <Box row align="center" gap={1} style={styles.flag} testID={`dashboard-flag-${flag}`}>
      <Icon name={mark.icon} size="sm" tone={mark.tone} />
      <Box style={styles.flag}>
        <Text variant="secondary" tone={mark.tone}>
          {text}
        </Text>
      </Box>
    </Box>
  );
}

type EmptyProps = {
  panel: DashboardPanel;
  onInvite: () => void;
};

/**
 * Lo que se ve en lugar de las filas: el fallo con «Reintentar» (sin datos nunca se enseña «cargando» si falló o espera a la red,
 * ADR 0023), la carga, «aún no tienes clientes» con el camino a invitar al primero, o «ningún cliente cumple este filtro».
 */
export function DashboardEmpty({ panel, onInvite }: EmptyProps) {
  const { t } = useTranslation(['dashboard']);
  if (panel.rows === null) {
    return (
      <QueryStatus
        query={panel.query}
        loadingMessage={t('dashboard:loading')}
        retryLabel={t('dashboard:retry')}
        retryTestID="dashboard-retry"
      />
    );
  }
  if (panel.rows.length === 0) {
    return (
      <Box gap={3}>
        <Text tone="secondary">{t('dashboard:empty.text')}</Text>
        <Button
          testID="dashboard-invite"
          icon="userplus"
          label={t('dashboard:empty.invite')}
          accessibilityHint={t('dashboard:empty.inviteHint')}
          onPress={onInvite}
          fullWidth
        />
      </Box>
    );
  }
  return <Text tone="secondary">{t('dashboard:noMatch')}</Text>;
}
