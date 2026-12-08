import { FlashList } from '@shopify/flash-list';
import { useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { mapSupabaseError, type AppErrorCode } from '@/core/errors';
import { useTranslation } from '@/core/i18n';
import { isWaitingForNetwork } from '@/core/query';
import { useToast } from '@/features/feedback';
import { Box, Button, Card, ListItem, Text } from '@/ui/primitives';
import { createStyles, useTheme } from '@/ui/theme';

import {
  DEFAULT_MEASUREMENT_TYPE,
  MEASUREMENT_TYPES,
  sortMeasurementEntries,
  summarizeMeasurement,
  type MeasurementEntry,
  type MeasurementType,
} from '../domain/measurements';
import { useMeasurementHistory, useRefreshMeasurementsOnFocus } from '../hooks/use-measurements';
import { formatDay } from './format-day';
import { useMeasurementText } from './measurement-text';

const useStyles = createStyles((theme) => ({
  list: { padding: theme.density.client.margin },
  header: { gap: theme.density.client.cardGap, paddingBottom: theme.density.client.cardGap },
  separator: { height: theme.borderWidth.default, backgroundColor: theme.color.border.subtle },
}));

function Separator() {
  const styles = useStyles();
  return <View style={styles.separator} />;
}

/** Un botón por tipo: el del tipo que se ve va relleno y además dice «seleccionada» (el estado no va solo por color). */
function TypeSelector({
  selected,
  onChange,
}: {
  selected: MeasurementType;
  onChange: (type: MeasurementType) => void;
}) {
  const { t } = useTranslation(['tracking']);
  const text = useMeasurementText();
  return (
    <Box row wrap gap={2}>
      {MEASUREMENT_TYPES.map((type) => {
        const isSelected = type === selected;
        const name = text.names[type];
        return (
          <Button
            key={type}
            testID={`measurement-type-${type}`}
            variant={isSelected ? 'primary' : 'secondary'}
            label={name}
            accessibilityLabel={
              isSelected ? t('tracking:measurements.typeSelected', { name }) : name
            }
            onPress={() => {
              onChange(type);
            }}
          />
        );
      })}
    </Box>
  );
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

/** Cargando, o el fallo (también «sin red», ADR 0023) con «Reintentar»: lo que se ve mientras no hay historial que enseñar. */
function MeasurementsStatus({
  failure,
  onRetry,
}: {
  failure: AppErrorCode | null;
  onRetry: () => void;
}) {
  const { t } = useTranslation(['tracking', 'errors']);
  const theme = useTheme();
  if (failure !== null) {
    return (
      <Box gap={3}>
        <Text tone="danger" accessibilityRole="alert" accessibilityLiveRegion="polite">
          {t(`errors:${failure}`)}
        </Text>
        <Button variant="secondary" label={t('tracking:measurements.retry')} onPress={onRetry} />
      </Box>
    );
  }
  return (
    <Box row align="center" gap={3}>
      <ActivityIndicator color={theme.color.brand.primary} />
      <Text tone="secondary" accessibilityLiveRegion="polite">
        {t('tracking:measurements.loading')}
      </Text>
    </Box>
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
  const { showError } = useToast();
  const { refetch } = query;
  useRefreshMeasurementsOnFocus();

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

  const sorted = useMemo(
    () => (query.data === undefined ? [] : sortMeasurementEntries(query.data)),
    [query.data],
  );

  let failure: AppErrorCode | null = null;
  if (query.data === undefined) {
    failure = query.isError
      ? mapSupabaseError(query.error).code
      : isWaitingForNetwork(query)
        ? 'network'
        : null;
  }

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
      <TypeSelector selected={type} onChange={setType} />
      {query.data === undefined ? (
        <MeasurementsStatus
          failure={failure}
          onRetry={() => {
            void refetch();
          }}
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
      onRefresh={() => {
        void refetch();
      }}
    />
  );
}
