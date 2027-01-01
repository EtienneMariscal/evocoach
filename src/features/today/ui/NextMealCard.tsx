import { useTranslation } from '@/core/i18n';
import { formatDecimal } from '@/core/utils/format-number';
import { mealTotals, useMealTitle } from '@/features/plans';
import { Box, Card, Column, Icon, Text } from '@/ui/primitives';

import { namedFoods, nextMeal } from '../domain/next-meal';
import type { TodayDay } from '../domain/today-plan';
import { useMealCompletions } from '../hooks/use-meal-completions';

/**
 * «Próxima comida» (ADR 0107): qué toca después de lo último marcado, con sus alimentos, kcal y macros. Solo informa: se marca en su
 * tarjeta, más abajo. Mientras no se sabe qué hay marcado, o si ya no queda ninguna, no ocupa sitio.
 */
export function NextMealCard({ day, today }: { day: TodayDay; today: string }) {
  const { t } = useTranslation(['today']);
  const mealTitle = useMealTitle();
  const completions = useMealCompletions(today);
  const meal = completions.data === undefined ? null : nextMeal(day, completions.data);
  if (meal === null) {
    return null;
  }
  const title = mealTitle(meal);
  const totals = mealTotals(meal);
  const values = {
    kcal: formatDecimal(totals.kcal, 0),
    protein: formatDecimal(totals.proteinG, 0),
    carbs: formatDecimal(totals.carbsG, 0),
    fat: formatDecimal(totals.fatG, 0),
  };
  const { names, more } = namedFoods(meal);
  const foods = more === 0 ? names : t('today:next.moreFoods', { foods: names, count: more });
  return (
    <Card testID="next-meal">
      <Text variant="label" tone="secondary" accessibilityRole="header">
        {t('today:next.title')}
      </Text>
      <Box
        row
        wrap
        align="center"
        gap={3}
        accessible
        accessibilityLabel={t('today:next.label', { meal: title, foods, ...values })}
      >
        <Box padding={3} radius="lg" background="subtle">
          <Icon name="utensils" />
        </Box>
        <Column min="text">
          <Text variant="label" tone="secondary">
            {title}
          </Text>
          <Text variant="bodyStrong">{foods}</Text>
          <Text variant="caption" tone="secondary">
            {t('today:next.macros', values)}
          </Text>
        </Column>
        <Text variant="bodyStrong" numeric>
          {t('today:next.kcal', values)}
        </Text>
      </Box>
    </Card>
  );
}
