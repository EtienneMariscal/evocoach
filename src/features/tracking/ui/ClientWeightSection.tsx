import { useMemo } from 'react';

import { useTranslation } from '@/core/i18n';
import { formatDecimal } from '@/core/utils/format-number';
import { QueryStatus, useRefreshErrorToast } from '@/features/feedback';
import { Card, Text } from '@/ui/primitives';

import { summarizeWeight, type WeightChartGeometry, type WeightEntry } from '../domain/weight';
import {
  useClientWeightHistory,
  useRefreshClientTrackingOnFocus,
} from '../hooks/use-client-tracking';
import { formatDay } from './format-day';
import { WeightChart, type ChartDescription } from './WeightChart';

/** El último peso, lo que cambió desde el anterior y la gráfica; o que aún no hay ninguno. Con las palabras de quien lo MIRA. */
function ClientWeightContent({ entries }: { entries: readonly WeightEntry[] }) {
  const { t } = useTranslation(['tracking']);
  const summary = useMemo(() => summarizeWeight(entries), [entries]);
  const { latest, previous, changeKg } = summary;

  if (latest === null) {
    return (
      <Text tone="secondary" testID="client-weight-empty">
        {t('tracking:clientView.weight.empty')}
      </Text>
    );
  }
  const since = previous === null ? '' : formatDay(previous.localDate);
  const amount = changeKg === null ? '' : formatDecimal(Math.abs(changeKg), 2);
  let change: string | null = null;
  if (changeKg === 0) {
    change = t('tracking:clientView.weight.change.same', { date: since });
  } else if (changeKg !== null && changeKg > 0) {
    change = t('tracking:clientView.weight.change.up', { value: amount, date: since });
  } else if (changeKg !== null) {
    change = t('tracking:clientView.weight.change.down', { value: amount, date: since });
  }

  const describe = (chart: WeightChartGeometry): ChartDescription => {
    const min = formatDecimal(chart.minKg, 2);
    const max = formatDecimal(chart.maxKg, 2);
    return {
      range: t('tracking:weight.chart.range', { min, max }),
      label: t('tracking:clientView.weight.chart', {
        from: formatDay(chart.first.localDate),
        to: formatDay(chart.last.localDate),
        first: formatDecimal(chart.first.valueKg, 2),
        last: formatDecimal(chart.last.valueKg, 2),
        min,
        max,
      }),
    };
  };

  return (
    <>
      <Text variant="label" tone="secondary">
        {t('tracking:weight.latest.label')}
      </Text>
      <Text variant="numberLarge" numeric testID="client-weight-latest">
        {t('tracking:weight.value', { value: formatDecimal(latest.valueKg, 2) })}
      </Text>
      <Text tone="secondary">{formatDay(latest.localDate)}</Text>
      {change === null ? null : <Text testID="client-weight-change">{change}</Text>}
      <WeightChart entries={entries} describe={describe} testID="client-weight-chart" />
    </>
  );
}

/**
 * El peso de un cliente en su ficha (T5.10, ADR 0057), SOLO LECTURA: el último valor, lo que cambió y la gráfica de lo que ha
 * registrado él. Lee de `useClientWeightHistory` (la RLS solo deja leerlo con vínculo activo) y se relee al recuperar el foco la
 * ficha (con las medidas, que cuelgan de la misma familia de claves). Sin lectura enseña la carga o el fallo con «Reintentar»
 * (nunca «cargando» sin red); con ella ya leída, un refresco que falla deja lo leído (obsoleto) y avisa con un aviso de texto.
 */
export function ClientWeightSection({ clientId }: { clientId: string }) {
  const { t } = useTranslation(['tracking']);
  const query = useClientWeightHistory(clientId);
  useRefreshClientTrackingOnFocus(clientId);
  useRefreshErrorToast(query);

  return (
    <Card density="pro" testID="client-weight">
      <Text variant="heading">{t('tracking:clientView.weight.title')}</Text>
      {query.data === undefined ? (
        <QueryStatus
          query={query}
          loadingMessage={t('tracking:clientView.weight.loading')}
          retryLabel={t('tracking:clientView.retry')}
        />
      ) : (
        <ClientWeightContent entries={query.data} />
      )}
    </Card>
  );
}
