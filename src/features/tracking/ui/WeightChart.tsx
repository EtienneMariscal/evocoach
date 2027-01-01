import { useMemo, useState } from 'react';
import { View, type LayoutChangeEvent } from 'react-native';
import Svg, { Circle, Polyline } from 'react-native-svg';

import { useTranslation } from '@/core/i18n';
import { formatDecimal } from '@/core/utils/format-number';
import { Box, Text } from '@/ui/primitives';
import { createStyles, useTheme } from '@/ui/theme';

import { buildWeightChart, type WeightChartGeometry, type WeightEntry } from '../domain/weight';
import { formatDay } from './format-day';

/** Alto del dibujo (dp). El ancho es el que da el diseño de la pantalla. */
const CHART_HEIGHT = 160;
/** Con tantos puntos o menos se pinta cada registro; con más solo la línea y el último punto. */
const MAX_DOTTED_POINTS = 31;

const useStyles = createStyles((theme) => ({
  chart: { gap: theme.space[2] },
  canvas: { height: CHART_HEIGHT },
}));

/** Los dos textos de la gráfica: el rango que se ve y la frase que la describe al lector de pantalla. */
export type ChartDescription = { readonly range: string; readonly label: string };

type Props = {
  entries: readonly WeightEntry[];
  /**
   * Los textos de la gráfica con la unidad que toque (T5.10: la ficha del profesional la usa para las medidas y para el peso de
   * otra persona). Sin él, los del peso del propio cliente.
   */
  describe?: (chart: WeightChartGeometry) => ChartDescription;
  /** Prefijo de los `testID` de la gráfica y de sus partes (`-canvas`, `-line`, `-dot`, `-last`). */
  testID?: string;
  /** Con la media de 7 días como línea y los registros como puntos (ADR 0111). Para lo que se apunta casi a diario: el peso. */
  trend?: boolean;
};

/**
 * La gráfica del peso (T5.6, sin cuadrícula desde el ADR 0111): una línea con el calendario en el eje horizontal (`buildWeightChart`, dominio puro) dibujada con
 * `react-native-svg`. Con menos de dos registros no hay línea y no se pinta nada. Es un dibujo: para el lector de pantalla es UNA
 * imagen con una frase que dice de dónde a dónde va y entre qué valores; y lo que se ve (rango y fechas de los extremos) también
 * va en texto, no solo en la línea. El ancho se mide al pintarse (`onLayout`).
 */
export function WeightChart({ entries, describe, testID = 'weight-chart', trend = false }: Props) {
  const { t } = useTranslation(['tracking']);
  const theme = useTheme();
  const styles = useStyles();
  const [width, setWidth] = useState(0);
  const padding = theme.space[3];

  const chart = useMemo(
    () =>
      buildWeightChart(entries, {
        // Mientras no se ha medido, un ancho mínimo válido: las estadísticas (rango, extremos) no dependen del ancho.
        width: Math.max(width, 2 * padding + 1),
        height: CHART_HEIGHT,
        padding,
      }),
    [entries, width, padding],
  );
  if (chart === null) {
    return null;
  }

  // Los textos del peso del propio cliente («tu peso»): lo que se enseña cuando quien llama no pasa los suyos.
  const describeOwnWeight = (geometry: WeightChartGeometry): ChartDescription => {
    const min = formatDecimal(geometry.minKg, 2);
    const max = formatDecimal(geometry.maxKg, 2);
    return {
      range: t('tracking:weight.chart.range', { min, max }),
      label: t('tracking:weight.chart.label', {
        from: formatDay(geometry.first.localDate),
        to: formatDay(geometry.last.localDate),
        first: formatDecimal(geometry.first.valueKg, 2),
        last: formatDecimal(geometry.last.valueKg, 2),
        min,
        max,
      }),
    };
  };

  const onLayout = (event: LayoutChangeEvent) => {
    setWidth(Math.round(event.nativeEvent.layout.width));
  };
  const week = trend ? chart.trend : null;
  // Con la tendencia los puntos son pequeños y neutros: caben todos.
  const showDots = week !== null || chart.points.length <= MAX_DOTTED_POINTS;
  const lastPoint = week?.end ?? chart.points[chart.points.length - 1];
  const description = describe === undefined ? describeOwnWeight(chart) : describe(chart);

  return (
    <View
      testID={testID}
      accessible
      accessibilityRole="image"
      accessibilityLabel={
        week === null
          ? description.label
          : t('tracking:weight.chart.trend', {
              label: description.label,
              first: formatDecimal(week.firstKg, 2),
              last: formatDecimal(week.lastKg, 2),
            })
      }
      style={styles.chart}
    >
      <Text variant="caption" tone="secondary">
        {description.range}
      </Text>
      <View
        testID={`${testID}-canvas`}
        style={styles.canvas}
        onLayout={onLayout}
        importantForAccessibility="no-hide-descendants"
      >
        {width > 0 ? (
          <Svg width={width} height={CHART_HEIGHT}>
            {showDots
              ? chart.points.map((point) => (
                  <Circle
                    testID={`${testID}-dot`}
                    key={point.entry.id}
                    cx={point.x}
                    cy={point.y}
                    r={week === null ? theme.space[1] : theme.space[1] / 2}
                    fill={week === null ? theme.color.brand.accent : theme.color.border.default}
                  />
                ))
              : null}
            <Polyline
              testID={`${testID}-line`}
              points={week?.polyline ?? chart.polyline}
              fill="none"
              stroke={theme.color.brand.accent}
              strokeWidth={theme.borderWidth.strong}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
            {lastPoint === undefined ? null : (
              <Circle
                testID={`${testID}-last`}
                cx={lastPoint.x}
                cy={lastPoint.y}
                r={theme.space[2]}
                fill={theme.color.brand.accent}
              />
            )}
          </Svg>
        ) : null}
      </View>
      <Box row gap={2}>
        <Box flex={1}>
          <Text variant="caption" tone="secondary">
            {formatDay(chart.first.localDate)}
          </Text>
        </Box>
        <Box flex={1}>
          <Text variant="caption" tone="secondary" align="right">
            {formatDay(chart.last.localDate)}
          </Text>
        </Box>
      </Box>
      {week === null ? null : (
        <Text variant="caption" tone="secondary">
          {t('tracking:weight.chart.legend')}
        </Text>
      )}
    </View>
  );
}
