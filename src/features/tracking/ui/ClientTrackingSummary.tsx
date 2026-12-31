import { useTranslation } from '@/core/i18n';
import { QueryStatus, useRefreshErrorToast } from '@/features/feedback';
import { Box, Card, Column, Text } from '@/ui/primitives';

import {
  MEASUREMENT_TYPES,
  summarizeMeasurement,
  type MeasurementEntry,
  type MeasurementType,
} from '../domain/measurements';
import { summarizeWeight } from '../domain/weight';
import {
  useClientRecentMeasurements,
  useClientWeightHistory,
  useRefreshClientTrackingOnFocus,
} from '../hooks/use-client-tracking';
import { formatDay } from './format-day';
import { useMeasurementText } from './measurement-text';
import { useClientWeightChangeText } from './use-weight-change-text';
import { WeightGlance } from './WeightGlance';

type RowProps = { type: MeasurementType; entries: readonly MeasurementEntry[] };

/** Una medida: su nombre y su día, el último valor y lo que cambió. El lector de pantalla lo dice en una frase. */
function MeasurementRow({ type, entries }: RowProps) {
  const { t } = useTranslation(['tracking']);
  const text = useMeasurementText();
  const summary = summarizeMeasurement(entries, type);
  const { latest, change } = summary;
  if (latest === null) {
    return null;
  }
  const value = text.value(type, latest.value);
  const day = formatDay(latest.localDate);
  const sentence = text.change(type, summary);
  let delta: string | null = null;
  if (change !== null) {
    const amount = text.delta(type, Math.abs(change));
    delta =
      change === 0
        ? t('tracking:clientView.measurements.same')
        : change > 0
          ? t('tracking:clientView.measurements.up', { value: amount })
          : t('tracking:clientView.measurements.down', { value: amount });
  }
  return (
    <Box
      row
      wrap
      align="center"
      gap={3}
      accessible
      accessibilityLabel={[text.names[type], value, day, sentence]
        .filter((part) => part !== null)
        .join('. ')}
      testID={`client-measurement-${type}`}
    >
      <Column min="text">
        <Text>{text.names[type]}</Text>
        <Text variant="caption" tone="secondary">
          {day}
        </Text>
      </Column>
      <Box align="flex-end">
        <Text variant="bodyStrong" numeric>
          {value}
        </Text>
        {delta === null ? null : (
          <Text variant="caption" tone="secondary" numeric>
            {delta}
          </Text>
        )}
      </Box>
    </Box>
  );
}

function MeasurementsCard({ clientId }: { clientId: string }) {
  const { t } = useTranslation(['tracking']);
  const query = useClientRecentMeasurements(clientId);
  useRefreshErrorToast(query);
  const entries = query.data;
  if (entries?.length === 0) {
    return null;
  }
  return (
    <Card density="pro" testID="client-measurements-summary">
      <Box row wrap justify="space-between" gap={2}>
        <Text variant="label" tone="secondary" accessibilityRole="header">
          {t('tracking:clientView.measurements.title')}
        </Text>
        <Text variant="label" tone="secondary">
          {t('tracking:clientView.measurements.sinceLast')}
        </Text>
      </Box>
      {entries === undefined ? (
        <QueryStatus
          query={query}
          loadingMessage={t('tracking:clientView.measurements.loading')}
          retryLabel={t('tracking:clientView.retry')}
          retryTestID="client-measurements-summary-retry"
        />
      ) : (
        MEASUREMENT_TYPES.map((type) => <MeasurementRow key={type} type={type} entries={entries} />)
      )}
    </Card>
  );
}

function WeightCard({ clientId }: { clientId: string }) {
  const { t } = useTranslation(['tracking']);
  const query = useClientWeightHistory(clientId);
  useRefreshErrorToast(query);
  const changeText = useClientWeightChangeText();
  if (query.data === undefined) {
    return (
      <Card density="pro" testID="client-weight-summary">
        <QueryStatus
          query={query}
          loadingMessage={t('tracking:clientView.weight.loading')}
          retryLabel={t('tracking:clientView.retry')}
          retryTestID="client-weight-summary-retry"
        />
      </Card>
    );
  }
  const summary = summarizeWeight(query.data);
  if (summary.latest === null) {
    return null;
  }
  return (
    <WeightGlance
      density="pro"
      entries={query.data}
      latest={summary.latest}
      change={changeText(summary)}
      testID="client-weight-summary"
    />
  );
}

/**
 * El último peso y las últimas medidas de un cliente, en el resumen de su ficha (ADR 0108). El detalle está en «Progreso». Lo que no ha registrado nunca no
 * ocupa sitio; cada tarjeta carga y falla por su cuenta.
 */
export function ClientTrackingSummary({ clientId }: { clientId: string }) {
  useRefreshClientTrackingOnFocus(clientId);
  return (
    <>
      <WeightCard clientId={clientId} />
      <MeasurementsCard clientId={clientId} />
    </>
  );
}
