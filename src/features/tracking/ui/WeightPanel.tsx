import { FlashList } from '@shopify/flash-list';
import { useRouter } from 'expo-router';
import { useMemo } from 'react';
import { View } from 'react-native';

import { useTranslation } from '@/core/i18n';
import { formatDecimal } from '@/core/utils/format-number';
import { QueryStatus, usePullToRefresh, useRefreshErrorToast } from '@/features/feedback';
import { Button, Card, ListItem, Text } from '@/ui/primitives';
import { createStyles } from '@/ui/theme';

import { sortWeightEntries, summarizeWeight, type WeightEntry } from '../domain/weight';
import { useRefreshWeightOnFocus, useWeightHistory } from '../hooks/use-weight';
import { formatDay } from './format-day';
import { WeightChart } from './WeightChart';

const useStyles = createStyles((theme) => ({
  list: { padding: theme.density.client.margin },
  header: { gap: theme.density.client.cardGap, paddingBottom: theme.density.client.cardGap },
  status: { padding: theme.density.client.margin },
  separator: { height: theme.borderWidth.default, backgroundColor: theme.color.border.subtle },
}));

function Separator() {
  const styles = useStyles();
  return <View style={styles.separator} />;
}

/** El último peso, lo que cambió desde el anterior y la gráfica; o la invitación a registrar el primero. */
function WeightSummary({ entries }: { entries: readonly WeightEntry[] }) {
  const { t } = useTranslation(['tracking']);
  const summary = useMemo(() => summarizeWeight(entries), [entries]);
  const { latest, previous, changeKg } = summary;

  if (latest === null) {
    return (
      <Card testID="weight-empty">
        <Text variant="heading">{t('tracking:weight.empty.title')}</Text>
        <Text tone="secondary">{t('tracking:weight.empty.description')}</Text>
      </Card>
    );
  }
  const since = previous === null ? '' : formatDay(previous.localDate);
  const amount = changeKg === null ? '' : formatDecimal(Math.abs(changeKg), 2);
  let change: string | null = null;
  if (changeKg === 0) {
    change = t('tracking:weight.change.same', { date: since });
  } else if (changeKg !== null && changeKg > 0) {
    change = t('tracking:weight.change.up', { value: amount, date: since });
  } else if (changeKg !== null) {
    change = t('tracking:weight.change.down', { value: amount, date: since });
  }
  return (
    <>
      <Card testID="weight-latest">
        <Text variant="label" tone="secondary">
          {t('tracking:weight.latest.label')}
        </Text>
        <Text variant="numberLarge" numeric>
          {t('tracking:weight.value', { value: formatDecimal(latest.valueKg, 2) })}
        </Text>
        <Text tone="secondary">{formatDay(latest.localDate)}</Text>
        {change === null ? null : <Text testID="weight-change">{change}</Text>}
      </Card>
      <WeightChart entries={entries} />
    </>
  );
}

/**
 * El peso del cliente (T5.6, ADR 0050): su último valor, lo que cambió, la gráfica y el historial completo (una `FlashList`: son
 * hasta 400 días) con el botón que abre el formulario. Lee de `useWeightHistory`; se relee al recuperar el foco. Sin historial
 * leído enseña la carga o el fallo con «Reintentar» (nunca «cargando» sin red); con el historial ya leído, un refresco que falla
 * deja la lista (obsoleta) y avisa con un aviso de texto.
 */
export function WeightPanel() {
  const { t } = useTranslation(['tracking']);
  const styles = useStyles();
  const router = useRouter();
  const query = useWeightHistory();
  useRefreshErrorToast(query);
  const onRefresh = usePullToRefresh(query);
  useRefreshWeightOnFocus();

  const sorted = useMemo(
    () => (query.data === undefined ? [] : sortWeightEntries(query.data)),
    [query.data],
  );

  if (query.data === undefined) {
    return (
      <View style={styles.status}>
        <QueryStatus
          query={query}
          loadingMessage={t('tracking:weight.loading')}
          retryLabel={t('tracking:weight.retry')}
        />
      </View>
    );
  }

  const header = (
    <View style={styles.header}>
      <Button
        testID="weight-add"
        label={t('tracking:weight.add')}
        accessibilityHint={t('tracking:weight.addHint')}
        onPress={() => {
          router.push('/client/weight/new');
        }}
        fullWidth
      />
      <WeightSummary entries={sorted} />
      {sorted.length === 0 ? null : (
        <Text variant="heading">{t('tracking:weight.history.title')}</Text>
      )}
    </View>
  );

  return (
    <FlashList
      testID="weight-list"
      data={sorted}
      keyExtractor={(entry) => entry.id}
      renderItem={({ item }) => (
        <ListItem
          testID={`weight-row-${item.localDate}`}
          title={formatDay(item.localDate)}
          trailing={
            <Text numeric>
              {t('tracking:weight.value', { value: formatDecimal(item.valueKg, 2) })}
            </Text>
          }
        />
      )}
      ItemSeparatorComponent={Separator}
      ListHeaderComponent={header}
      contentContainerStyle={styles.list}
      refreshing={query.isRefetching}
      onRefresh={onRefresh}
    />
  );
}
