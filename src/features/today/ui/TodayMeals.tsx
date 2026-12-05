import { useTranslation } from '@/core/i18n';
import { formatDecimal } from '@/core/utils/format-number';
import { dayTotals, MacroLine, mealTotals } from '@/features/plans';
import { Box, Card, Text } from '@/ui/primitives';

import type { MealType, TodayDay, TodayMeal, TodayPlan } from '../domain/today-plan';

/** Los nombres de los tipos de comida (los mismos textos que enseña el profesional al montarlas). */
function useMealTypeLabels(): Record<MealType, string> {
  const { t } = useTranslation(['plans']);
  return {
    breakfast: t('plans:mealTypes.breakfast'),
    mid_morning: t('plans:mealTypes.mid_morning'),
    lunch: t('plans:mealTypes.lunch'),
    snack: t('plans:mealTypes.snack'),
    dinner: t('plans:mealTypes.dinner'),
    other: t('plans:mealTypes.other'),
  };
}

/** Una comida del día: su nombre, sus alimentos con la cantidad y las kcal, y lo que suma. */
function MealCard({ meal }: { meal: TodayMeal }) {
  const { t } = useTranslation(['today', 'plans']);
  const labels = useMealTypeLabels();
  const type = labels[meal.mealType];
  const title =
    meal.label === null ? type : t('plans:builder.meals.withLabel', { label: meal.label, type });
  return (
    <Card>
      <Text variant="heading">{title}</Text>
      {meal.items.length === 0 ? (
        <Text tone="secondary">{t('today:meal.empty')}</Text>
      ) : (
        <>
          {meal.items.map((item) => (
            <Box key={item.id} gap={1}>
              <Text>{item.foodName}</Text>
              <Text variant="secondary" tone="secondary">
                {t('plans:builder.items.row', {
                  quantity: formatDecimal(item.quantityG, 2),
                  kcal: formatDecimal(item.kcal, 0),
                })}
              </Text>
            </Box>
          ))}
          <MacroLine label={t('plans:builder.totals.meal')} macros={mealTotals(meal)} />
        </>
      )}
    </Card>
  );
}

type DayProps = {
  plan: TodayPlan;
  day: TodayDay;
  /** El lugar del día en el plan (empieza en 1). */
  number: number;
};

/** El día que toca hoy: el nombre de la dieta, qué día es, sus comidas y el total del día. */
export function TodayMeals({ plan, day, number }: DayProps) {
  const { t } = useTranslation(['today', 'plans']);
  const count = plan.days.length;
  const dayTitle = day.name ?? t('plans:builder.days.defaultName', { number });
  const subtitle = count > 1 ? t('today:day.ofCount', { day: dayTitle, number, count }) : day.name;
  const hasItems = day.meals.some((meal) => meal.items.length > 0);
  return (
    <Box gap={4}>
      <Box gap={1}>
        <Text variant="title">{plan.name}</Text>
        {subtitle === null ? null : <Text tone="secondary">{subtitle}</Text>}
      </Box>
      {day.meals.length === 0 ? (
        <Text tone="secondary">{t('today:day.noMeals')}</Text>
      ) : (
        day.meals.map((meal) => <MealCard key={meal.id} meal={meal} />)
      )}
      {hasItems ? (
        <MacroLine label={t('plans:builder.totals.day')} macros={dayTotals(day)} />
      ) : null}
    </Box>
  );
}
