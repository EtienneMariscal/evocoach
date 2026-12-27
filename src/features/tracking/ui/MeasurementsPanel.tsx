import { FlashList } from '@shopify/flash-list';
import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { View } from 'react-native';

import { useTranslation } from '@/core/i18n';
import { QueryStatus, usePullToRefresh, useRefreshErrorToast } from '@/features/feedback';
import { Button, Card, ListItem, Text } from '@/ui/primitives';
import { createStyles } from '@/ui/theme';

import {
  DEFAULT_MEASUREMENT_TYPE,
  sortMeasurementEntries,
  summarizeMeasurement,
  type MeasurementEntry,
  type MeasurementType,
} from '../domain/measurements';
import { useMeasurementHistory, useRefreshMeasurementsOnFocus } from '../hooks/use-measurements';
import { formatDay } from './format-day';
import { useMeasurementText } from './measurement-text';
import { MeasurementTypeSelector } from './MeasurementTypeSelector';

const useStyles = createStyles((theme) => ({
  list: { padding: theme.density.client.margin },
  header: { gap: theme.density.client.cardGap, paddingBottom: theme.density.client.cardGap },
  separator: { height: theme.borderWidth.default, backgroundColor: theme.color.border.subtle },
}));

function Separator() {
  const styles = useStyles();
  return <View style={styles.separator} />;
}

/** La última medida del tipo, lo que cambió desde la anterior; o la invitación a registrar la primera. */
function MeasurementSummaryCard({
  entries,
  type,
}: {
  entries: readonly MeasurementEntry[];
  type: MeasurementType;
}) {
  const { t } = useTranslation(['tracking']);
  const text = useMeasurementText();
  const summary = useMemo(() => summarizeMeasurement(entries, type), [entries, type]);
  const { latest, previous, change } = summary;

  if (latest === null) {
    return (
      <Card testID="measurement-empty">
        <Text variant="heading">{t('tracking:measurements.empty.title')}</Text>
        <Text tone="secondary">{t('tracking:measurements.empty.description')}</Text>
      </Card>
    );
  }
  const since = previous === null ? '' : formatDay(previous.localDate);
  const amount = change === null ? '' : text.delta(type, Math.abs(change));
  let changeText: string | null = null;
  if (change === 0) {
    changeText = t('tracking:measurements.change.same', { date: since });
  } else if (change !== null && change > 0) {
    changeText = t('tracking:measurements.change.up', { value: amount, date: since });
  } else if (change !== null) {
    changeText = t('tracking:measurements.change.down', { value: amount, date: since });
  }
  return (
    <Card testID="measurement-latest">
      <Text variant="label" tone="secondary">
        {t('tracking:measurements.latest.label')}
      </Text>
      <Text variant="numberLarge" numeric>
        {text.value(type, latest.value)}
      </Text>
      <Text tone="secondary">{formatDay(latest.localDate)}</Text>
      {changeText === null ? null : <Text testID="measurement-change">{changeText}</Text>}
    </Card>
  );
}

/**
 * Las medidas del cliente (T5.7, ADR 0053): un selector de tipo (cintura, cadera, pecho, brazo, muslo, % de grasa) y, del tipo
 * elegido, su última medida, lo que cambió y el historial completo (una `FlashList`: hasta 400 días), con el botón que abre el
 * formulario ya con ese tipo. Lee de `useMeasurementHistory`; se relee al recuperar el foco. Sin historial leído enseña, bajo el
 * selector, la carga o el fallo con «Reintentar» (nunca «cargando» sin red); con el historial ya leído, un refresco que falla deja
 * la lista (obsoleta) y avisa con un aviso de texto. Es UNA sola lista en todos los estados: cambiar de tipo no vuelve a montar el
 * selector (no se pierde el foco del lector de pantalla) ni espera a la lectura del tipo anterior.
 */
export function MeasurementsPanel() {
  const { t } = useTranslation(['tracking']);
  const styles = useStyles();
  const router = useRouter();
  const text = useMeasurementText();
  const [type, setType] = useState<MeasurementType>(DEFAULT_MEASUREMENT_TYPE);
  const query = useMeasurementHistory(type);
  useRefreshErrorToast(query);
  const onRefresh = usePullToRefresh(query);
  useRefreshMeasurementsOnFocus();

  const sorted = useMemo(
    () => (query.data === undefined ? [] : sortMeasurementEntries(query.data)),
    [query.data],
  );

  const header = (
    <View style={styles.header}>
      <Button
        testID="measurement-add"
        label={t('tracking:measurements.add')}
        accessibilityHint={t('tracking:measurements.addHint')}
        onPress={() => {
          router.push({ pathname: '/client/measurements/new', params: { type } });
        }}
        fullWidth
      />
      <MeasurementTypeSelector selected={type} onChange={setType} />
      {query.data === undefined ? (
        <QueryStatus
          query={query}
          loadingMessage={t('tracking:measurements.loading')}
          retryLabel={t('tracking:measurements.retry')}
        />
      ) : (
        <>
          <MeasurementSummaryCard entries={sorted} type={type} />
          {sorted.length === 0 ? null : (
            <Text variant="heading">{t('tracking:measurements.history.title')}</Text>
          )}
        </>
      )}
    </View>
  );

  return (
    <FlashList
      testID="measurement-list"
      data={sorted}
      keyExtractor={(entry) => entry.id}
      renderItem={({ item }) => (
        <ListItem
          testID={`measurement-row-${item.localDate}`}
          title={formatDay(item.localDate)}
          trailing={<Text numeric>{text.value(item.type, item.value)}</Text>}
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
