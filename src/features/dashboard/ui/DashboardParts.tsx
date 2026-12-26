import { ActivityIndicator, View } from 'react-native';

import { useTranslation } from '@/core/i18n';
import { Box, Button, Card, Text } from '@/ui/primitives';
import { createStyles, useTheme } from '@/ui/theme';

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
      <Box flex={1}>
        <Text>{label}</Text>
        {caption === undefined ? null : (
          <Text variant="caption" tone="secondary">
            {caption}
          </Text>
        )}
      </Box>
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

/** Cómo se pinta cada bandera: un signo y un tono además del texto, porque el estado no va solo por color. */
const FLAG_MARKS = {
  inactive: { glyph: '!', tone: 'danger' },
  low_adherence: { glyph: '!', tone: 'danger' },
  checkin_overdue: { glyph: '!', tone: 'warning' },
  checkin_to_review: { glyph: '•', tone: 'info' },
} as const satisfies Record<DashboardFlag, { glyph: string; tone: 'danger' | 'warning' | 'info' }>;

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

/** El signo se oculta al lector de pantalla: el texto de al lado ya dice lo mismo con palabras. */
export function FlagBadge({ flag, text }: FlagBadgeProps) {
  const mark = FLAG_MARKS[flag];
  return (
    <Box row align="center" gap={1} testID={`dashboard-flag-${flag}`}>
      <Box importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        <Text variant="bodyStrong" tone={mark.tone}>
          {mark.glyph}
        </Text>
      </Box>
      <Text variant="secondary" tone={mark.tone}>
        {text}
      </Text>
    </Box>
  );
}

type RiskRowProps = {
  row: DashboardRow;
  onOpen: (row: DashboardRow) => void;
};

/**
 * Un cliente del panel: nombre, cuánto hace de su última actividad, adherencia y las banderas que tiene. Toda la tarjeta abre su
 * ficha; para el lector de pantalla es un solo botón con una frase que lo dice todo.
 */
export function RiskRow({ row, onOpen }: RiskRowProps) {
  const { t } = useTranslation(['dashboard']);
  const activityText = useActivityText();
  const flagText = useFlagText();
  const name = row.fullName ?? t('dashboard:row.unnamed');
  const activity = activityText(row);
  const adherence =
    row.adherence7d === null
      ? t('dashboard:row.noAdherence')
      : t('dashboard:row.adherencePercent', { percent: row.adherence7d });
  const flags = row.flags.map((flag) => ({ flag, text: flagText(flag, row) }));
  const label =
    flags.length === 0
      ? t('dashboard:row.a11y', { name, activity, adherence })
      : t('dashboard:row.a11yFlags', {
          name,
          activity,
          adherence,
          flags: flags.map((item) => item.text).join('. '),
        });

  return (
    <Card
      density="pro"
      testID={`dashboard-row-${row.clientId}`}
      accessibilityLabel={label}
      accessibilityHint={t('dashboard:row.openHint')}
      onPress={() => {
        onOpen(row);
      }}
    >
      <Box row justify="space-between" align="flex-start" gap={3}>
        <Box flex={1} gap={1}>
          <Text variant="bodyStrong">{name}</Text>
          <Text variant="secondary" tone="secondary">
            {activity}
          </Text>
        </Box>
        <Box align="flex-end">
          <Text variant="bodyStrong" numeric testID={`dashboard-adherence-${row.clientId}`}>
            {adherence}
          </Text>
          <Text variant="caption" tone="secondary">
            {t('dashboard:row.adherence')}
          </Text>
        </Box>
      </Box>
      {flags.length === 0 ? null : (
        <Box row wrap gap={3}>
          {flags.map((item) => (
            <FlagBadge key={item.flag} flag={item.flag} text={item.text} />
          ))}
        </Box>
      )}
    </Card>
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
  const { t } = useTranslation(['dashboard', 'errors']);
  const theme = useTheme();
  if (panel.failure !== null) {
    return (
      <Box gap={3}>
        <Text tone="danger" accessibilityRole="alert" accessibilityLiveRegion="polite">
          {t(`errors:${panel.failure}`)}
        </Text>
        <Button
          testID="dashboard-retry"
          variant="secondary"
          label={t('dashboard:retry')}
          onPress={() => {
            void panel.query.refetch();
          }}
        />
      </Box>
    );
  }
  if (panel.rows === null) {
    return (
      <Box row align="center" gap={3}>
        <ActivityIndicator color={theme.color.brand.primary} />
        <Text tone="secondary" accessibilityLiveRegion="polite">
          {t('dashboard:loading')}
        </Text>
      </Box>
    );
  }
  if (panel.rows.length === 0) {
    return (
      <Box gap={3}>
        <Text tone="secondary">{t('dashboard:empty.text')}</Text>
        <Button
          testID="dashboard-invite"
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
