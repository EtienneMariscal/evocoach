import { useTranslation } from '@/core/i18n';
import { formatDecimal } from '@/core/utils/format-number';
import { Box, Card, Column, ProgressBar, ProgressRing, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';

import { daySummary, ratioOf, type Amount } from '../domain/day-summary';
import type { TodayDay } from '../domain/today-plan';
import { useMealCompletions } from '../hooks/use-meal-completions';

function Macro({ id, name, amount }: { id: string; name: string; amount: Amount }) {
  const { t } = useTranslation(['today']);
  const values = {
    done: formatDecimal(amount.done, 0),
    planned: formatDecimal(amount.planned, 0),
  };
  return (
    <Column min="field">
      <Box
        gap={1}
        accessible
        accessibilityLabel={t('today:summary.macroLabel', { name, ...values })}
        testID={`day-summary-${id}`}
      >
        <Text variant="secondary" numeric>
          {t('today:summary.macro', values)}
        </Text>
        <ProgressBar ratio={ratioOf(amount)} testID={`day-summary-${id}-bar`} />
        <Text variant="label" tone="secondary">
          {name}
        </Text>
      </Box>
    </Column>
  );
}

/**
 * «Tu día» (ADR 0105): las kcal que quedan de la dieta de hoy en un anillo, las comidas hechas y los tres macros con su barra. Sale de lo
 * marcado, así que cambia al tocar la casilla de una comida, también sin red. Mientras no se sabe qué hay marcado no se pinta:
 * diría que no ha comido nada (el fallo y su «Reintentar» los enseña `TodayMeals`).
 */
export function DaySummaryCard({ day, today }: { day: TodayDay; today: string }) {
  const { t } = useTranslation(['today']);
  const theme = useTheme();
  const completions = useMealCompletions(today);
  const summary = completions.data === undefined ? null : daySummary(day, completions.data);
  if (summary === null) {
    return null;
  }
  const { kcal, meals } = summary;
  const left = formatDecimal(Math.max(0, kcal.planned - kcal.done), 0);
  const eaten = t('today:summary.kcalDone', {
    done: formatDecimal(kcal.done, 0),
    planned: formatDecimal(kcal.planned, 0),
  });
  // Dentro del anillo el sitio es fijo: su letra crece menos. Lo mismo está dicho al lado, donde sí crece.
  const inRing = { maxFontSizeMultiplier: theme.maxFixedScale.bar };
  return (
    <Card testID="day-summary">
      <Text variant="label" tone="secondary" accessibilityRole="header">
        {t('today:summary.title')}
      </Text>
      <Box row wrap align="center" gap={4}>
        <Box
          accessible
          accessibilityRole="image"
          accessibilityLabel={t('today:summary.kcalLeftLabel', { left })}
        >
          <ProgressRing ratio={ratioOf(kcal)} testID="day-summary-ring">
            <Text variant="title" numeric accessibilityRole="text" {...inRing}>
              {left}
            </Text>
            <Text variant="caption" tone="secondary" align="center" {...inRing}>
              {t('today:summary.kcalLeft')}
            </Text>
          </ProgressRing>
        </Box>
        <Column min="text">
          <Text variant="bodyStrong">
            {meals.done === meals.planned
              ? t('today:summary.allDone')
              : t('today:summary.meals', { done: meals.done, count: meals.planned })}
          </Text>
          <Text variant="secondary" tone="secondary">
            {eaten}
          </Text>
        </Column>
      </Box>
      <Box row wrap gap={3}>
        <Macro id="protein" name={t('today:summary.protein')} amount={summary.proteinG} />
        <Macro id="carbs" name={t('today:summary.carbs')} amount={summary.carbsG} />
        <Macro id="fat" name={t('today:summary.fat')} amount={summary.fatG} />
      </Box>
    </Card>
  );
}
