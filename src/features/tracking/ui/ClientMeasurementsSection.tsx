import { useMemo, useState } from 'react';

import { useTranslation } from '@/core/i18n';
import { QueryStatus, useRefreshErrorToast } from '@/features/feedback';
import { Card, Text } from '@/ui/primitives';

import {
  DEFAULT_MEASUREMENT_TYPE,
  summarizeMeasurement,
  type MeasurementEntry,
  type MeasurementType,
} from '../domain/measurements';
import type { WeightChartGeometry, WeightEntry } from '../domain/weight';
import { useClientMeasurementHistory } from '../hooks/use-client-tracking';
import { formatDay } from './format-day';
import { useMeasurementText } from './measurement-text';
import { MeasurementTypeSelector } from './MeasurementTypeSelector';
import { WeightChart, type ChartDescription } from './WeightChart';

type ContentProps = {
  readonly entries: readonly MeasurementEntry[];
  readonly type: MeasurementType;
};

/** La última medida del tipo, lo que cambió y su gráfica; o que aún no hay ninguna. Con las palabras de quien la MIRA. */
function ClientMeasurementContent({ entries, type }: ContentProps) {
  const { t } = useTranslation(['tracking']);
  const text = useMeasurementText();
  const summary = useMemo(() => summarizeMeasurement(entries, type), [entries, type]);
  // La gráfica solo mira el valor numérico: sus registros llevan el valor en `valueKg` por ser los del peso, sea cual sea la unidad.
  const points = useMemo<readonly WeightEntry[]>(
    () =>
      entries.map((entry) => ({ id: entry.id, localDate: entry.localDate, valueKg: entry.value })),
    [entries],
  );
  const { latest, previous, change } = summary;

  if (latest === null) {
    return (
      <Text tone="secondary" testID="client-measurement-empty">
        {t('tracking:clientView.measurements.empty')}
      </Text>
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

  const describe = (chart: WeightChartGeometry): ChartDescription => {
    const min = text.value(type, chart.minKg);
    const max = text.value(type, chart.maxKg);
    return {
      range: t('tracking:clientView.measurements.range', { min, max }),
      label: t('tracking:clientView.measurements.chart', {
        name: text.names[type],
        from: formatDay(chart.first.localDate),
        to: formatDay(chart.last.localDate),
        first: text.value(type, chart.first.valueKg),
        last: text.value(type, chart.last.valueKg),
        min,
        max,
      }),
    };
  };

  return (
    <>
      <Text variant="label" tone="secondary">
        {t('tracking:measurements.latest.label')}
      </Text>
      <Text variant="numberLarge" numeric testID="client-measurement-latest">
        {text.value(type, latest.value)}
      </Text>
      <Text tone="secondary">{formatDay(latest.localDate)}</Text>
      {changeText === null ? null : <Text testID="client-measurement-change">{changeText}</Text>}
      <WeightChart entries={points} describe={describe} testID="client-measurement-chart" />
    </>
  );
}

/**
 * Las medidas de un cliente en su ficha (T5.10, ADR 0057), SOLO LECTURA: un selector de tipo y, del elegido, su última medida, lo
 * que cambió y su gráfica. Lee de `useClientMeasurementHistory` (la RLS solo deja leerlas con vínculo activo); se relee con el peso
 * al recuperar el foco la ficha (`ClientWeightSection`). Cambiar de tipo no vuelve a montar el selector (no se pierde el foco del
 * lector de pantalla) y, mientras se lee el nuevo, enseña la carga o el fallo con «Reintentar» (nunca «cargando» sin red); con el
 * tipo ya leído, un refresco que falla deja lo leído y avisa con un aviso de texto.
 */
export function ClientMeasurementsSection({ clientId }: { clientId: string }) {
  const { t } = useTranslation(['tracking']);
  const [type, setType] = useState<MeasurementType>(DEFAULT_MEASUREMENT_TYPE);
  const query = useClientMeasurementHistory(clientId, type);
  useRefreshErrorToast(query);

  return (
    <Card density="pro" testID="client-measurements">
      <Text variant="heading">{t('tracking:clientView.measurements.title')}</Text>
      <MeasurementTypeSelector selected={type} onChange={setType} />
      {query.data === undefined ? (
        <QueryStatus
          query={query}
          loadingMessage={t('tracking:clientView.measurements.loading')}
          retryLabel={t('tracking:clientView.retry')}
        />
      ) : (
        <ClientMeasurementContent entries={query.data} type={type} />
      )}
    </Card>
  );
}
