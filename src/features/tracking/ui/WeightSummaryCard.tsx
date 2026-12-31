import { View } from 'react-native';
import Svg, { Polyline } from 'react-native-svg';

import { useTranslation } from '@/core/i18n';
import { formatDecimal } from '@/core/utils/format-number';
import { Box, Card, Column, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';

import { buildWeightChart, summarizeWeight, type WeightEntry } from '../domain/weight';
import { useRefreshWeightOnFocus, useWeightHistory } from '../hooks/use-weight';
import { formatDay } from './format-day';
import { useWeightChangeText } from './use-weight-change-text';

/** La línea del peso en pequeño: solo la forma, sin ejes. Decorativa: la frase de al lado dice el cambio y la gráfica completa está en «Progreso». */
function WeightSpark({ entries }: { entries: readonly WeightEntry[] }) {
  const theme = useTheme();
  const box = { ...theme.size.spark, padding: theme.space[1] };
  const chart = buildWeightChart(entries, box);
  if (chart === null) {
    return null;
  }
  return (
    <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      <Svg width={box.width} height={box.height}>
        <Polyline
          testID="weight-summary-line"
          points={chart.polyline}
          fill="none"
          stroke={theme.color.brand.accent}
          strokeWidth={theme.borderWidth.strong}
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      </Svg>
    </View>
  );
}

/**
 * El último peso en «Hoy» (ADR 0105), con lo que cambió y su línea. La une la ruta. Quien no ha registrado ninguno no ve la tarjeta:
 * pesarse no es algo que la pantalla de cada día deba pedir (R11). Sin leer todavía, o si no se ha podido, tampoco ocupa sitio.
 */
export function WeightSummaryCard() {
  const { t } = useTranslation(['tracking']);
  const { data: entries } = useWeightHistory();
  useRefreshWeightOnFocus();
  const changeText = useWeightChangeText();
  if (entries === undefined) {
    return null;
  }
  const summary = summarizeWeight(entries);
  if (summary.latest === null) {
    return null;
  }
  const change = changeText(summary);
  return (
    <Card testID="weight-summary">
      <Text variant="label" tone="secondary" accessibilityRole="header">
        {t('tracking:weight.latest.label')}
      </Text>
      <Box row wrap align="center" gap={4}>
        <Column min="text">
          <Text variant="numberLarge" numeric>
            {t('tracking:weight.value', { value: formatDecimal(summary.latest.valueKg, 2) })}
          </Text>
          <Text variant="secondary" tone="secondary">
            {formatDay(summary.latest.localDate)}
          </Text>
        </Column>
        <WeightSpark entries={entries} />
      </Box>
      {change === null ? null : <Text variant="secondary">{change}</Text>}
    </Card>
  );
}
