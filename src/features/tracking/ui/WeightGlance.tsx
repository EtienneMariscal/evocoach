import { View } from 'react-native';
import Svg, { Polyline } from 'react-native-svg';

import { useTranslation } from '@/core/i18n';
import { formatDecimal } from '@/core/utils/format-number';
import { Box, Card, Column, Text } from '@/ui/primitives';
import { useTheme, type Density } from '@/ui/theme';

import { buildWeightChart, type WeightEntry } from '../domain/weight';
import { formatDay } from './format-day';

/** La línea del peso en pequeño: solo la forma, sin ejes. Decorativa: la frase de al lado dice el cambio y la gráfica completa está en «Progreso». */
function WeightSpark({ entries, testID }: { entries: readonly WeightEntry[]; testID: string }) {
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
          testID={testID}
          points={chart.trend?.polyline ?? chart.polyline}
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

type Props = {
  entries: readonly WeightEntry[];
  latest: WeightEntry;
  /** Lo que cambió desde el anterior, dicho a quien lo lee («has bajado» o «ha bajado»), o `null` si no hay otro. */
  change: string | null;
  density?: Density;
  testID: string;
};

/** El último peso con su línea y lo que cambió, en una tarjeta. La ven el cliente en «Hoy» y su profesional en la ficha. */
export function WeightGlance({ entries, latest, change, density = 'client', testID }: Props) {
  const { t } = useTranslation(['tracking']);
  return (
    <Card density={density} testID={testID}>
      <Text variant="label" tone="secondary" accessibilityRole="header">
        {t('tracking:weight.latest.label')}
      </Text>
      <Box row wrap align="center" gap={4}>
        <Column min="text">
          <Text variant="numberLarge" numeric>
            {t('tracking:weight.value', { value: formatDecimal(latest.valueKg, 2) })}
          </Text>
          <Text variant="secondary" tone="secondary">
            {formatDay(latest.localDate)}
          </Text>
        </Column>
        <WeightSpark entries={entries} testID={`${testID}-line`} />
      </Box>
      {change === null ? null : <Text variant="secondary">{change}</Text>}
    </Card>
  );
}
